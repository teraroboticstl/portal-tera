BEGIN;
-- Private registry: deliberately separate from shared profiles, course and PDI tables.
-- Installation does not enable a new login gate or change any user's access level.
CREATE TABLE public.team_registry_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.team_registry_settings(singleton) VALUES(true);
CREATE TABLE public.team_registry_fields (
 key text PRIMARY KEY CHECK(key ~ '^[a-z][a-z0-9_]{0,59}$'),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 180),
 kind text NOT NULL CHECK(kind IN ('text','textarea','email','date')),
 self_fill boolean NOT NULL DEFAULT false,
 required boolean NOT NULL DEFAULT false,
 position integer NOT NULL DEFAULT 0,
 CHECK(NOT required OR self_fill)
);
CREATE TABLE public.team_member_registry (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
 data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(data)='object'),
 emails text[] NOT NULL DEFAULT '{}',
 link_locked boolean NOT NULL DEFAULT false,
 merged_into uuid REFERENCES public.team_member_registry(id) ON DELETE RESTRICT,
 revision integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.team_registry_sources (
 source_key text PRIMARY KEY CHECK(length(source_key) BETWEEN 1 AND 180),
 record_id uuid NOT NULL REFERENCES public.team_member_registry(id) ON DELETE RESTRICT,
 imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.team_registry_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor uuid NOT NULL,
 action text NOT NULL,
 record_id uuid REFERENCES public.team_member_registry(id) ON DELETE RESTRICT,
 field_keys text[] NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['team_registry_settings','team_registry_fields','team_member_registry','team_registry_sources','team_registry_audit'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',tab);
 END LOOP;
END $$;
REVOKE ALL ON SEQUENCE public.team_registry_audit_id_seq FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.team_registry_is_member(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p LEFT JOIN public.portal_user_access a ON a.user_id=p.id
 WHERE p.id=p_user AND p.status='approved' AND coalesce(a.access_level,'') NOT IN ('public','student','management_readonly')
 AND (a.access_level IN ('trainee','member','leader','technician')
 OR (a.user_id IS NULL AND (p.member_role IN ('member','admin') OR p.role IN ('admin','mentor')))));
$$;
REVOKE ALL ON FUNCTION public.team_registry_is_member(uuid) FROM PUBLIC,anon,authenticated;

-- Only called by the authorized RPC. Validates dynamic columns without executing data.
CREATE FUNCTION public.team_registry_clean_data(p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE k text; v jsonb; result jsonb:='{}'; field public.team_registry_fields;
BEGIN
 IF p_data IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>400000 THEN
  RAISE EXCEPTION 'REGISTRY_INVALID_DATA'; END IF;
 FOR k,v IN SELECT * FROM jsonb_each(p_data) LOOP
  SELECT * INTO field FROM public.team_registry_fields WHERE key=k;
  IF NOT FOUND OR jsonb_typeof(v) IS DISTINCT FROM 'string' OR length(v#>>'{}')>4000 THEN RAISE EXCEPTION 'REGISTRY_INVALID_FIELD'; END IF;
  IF field.kind='date' AND btrim(v#>>'{}')<>'' THEN
   IF (v#>>'{}')!~'^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'REGISTRY_INVALID_DATE'; END IF;
   PERFORM (v#>>'{}')::date;
  END IF;
  IF field.kind='email' AND btrim(v#>>'{}')<>'' AND (v#>>'{}')!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'REGISTRY_INVALID_EMAIL'; END IF;
  result:=result||jsonb_build_object(k,btrim(v#>>'{}'));
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.team_registry_clean_data(jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.team_registry(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
 actor uuid:=auth.uid(); can_edit boolean:=false; can_read boolean:=false; enabled boolean;
 packet jsonb; fields jsonb; items jsonb; clean jsonb; patch jsonb; k text; v jsonb;
 rec public.team_member_registry; existing public.team_member_registry; target uuid; actor_email text; row_data jsonb; f jsonb;
 matches uuid[]; row_emails text[]; source_id uuid; row_source_key text; conflicts text[];
 outcomes jsonb:='[]'; more boolean; next_key text; after_key uuid; ambiguous boolean;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'REGISTRY_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_data IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object'
 OR octet_length(p_data::text)>4000000 THEN RAISE EXCEPTION 'REGISTRY_INVALID_REQUEST'; END IF;
 SELECT lower(email) INTO actor_email FROM auth.users WHERE id=actor AND email_confirmed_at IS NOT NULL;
 -- A generic leader/admin role is intentionally insufficient for this registry.
 can_edit:=EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND status='approved')
  AND NOT public.portal_management_assigned()
  AND (public.portal_access_level()='technician' OR (actor_email='teraroboticstl@gmail.com' AND public.is_admin()));
 can_read:=can_edit OR public.portal_management_reader();
 SELECT s.enabled INTO STRICT enabled FROM public.team_registry_settings s WHERE singleton;
 packet:=jsonb_build_object('actor',actor,'action',p_action,'can_read',can_read,'can_edit',can_edit,'enabled',enabled);

 IF p_action IN ('own_status','own_fill') THEN
  IF NOT public.team_registry_is_member(actor) THEN RAISE EXCEPTION 'REGISTRY_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
  IF NOT enabled THEN RETURN packet||jsonb_build_object('required',false,'fields','[]'::jsonb,'record',NULL); END IF;
  INSERT INTO public.team_member_registry(user_id) VALUES(actor) ON CONFLICT(user_id) DO NOTHING;
  SELECT * INTO STRICT rec FROM public.team_member_registry WHERE user_id=actor FOR UPDATE;
  IF p_action='own_fill' THEN
   IF (p_data->>'revision')::integer IS DISTINCT FROM rec.revision THEN RAISE EXCEPTION 'REGISTRY_STALE_RECORD'; END IF;
   clean:=public.team_registry_clean_data(p_data->'data');
   FOR k,v IN SELECT * FROM jsonb_each(clean) LOOP
    IF NOT EXISTS(SELECT 1 FROM public.team_registry_fields WHERE key=k AND self_fill)
     OR btrim(coalesce(rec.data->>k,''))<>'' THEN RAISE EXCEPTION 'REGISTRY_ONLY_MISSING_OWN_FIELDS' USING ERRCODE='42501'; END IF;
   END LOOP;
   UPDATE public.team_member_registry SET data=data||clean,revision=revision+1,updated_at=now() WHERE id=rec.id RETURNING * INTO rec;
   INSERT INTO public.team_registry_audit(actor,action,record_id,field_keys)
    VALUES(actor,'own_fill',rec.id,ARRAY(SELECT jsonb_object_keys(clean)));
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(fld) ORDER BY position,key),'[]') INTO fields FROM public.team_registry_fields fld WHERE self_fill;
  SELECT coalesce(jsonb_object_agg(fld.key,rec.data->fld.key),'{}') INTO clean FROM public.team_registry_fields fld WHERE self_fill AND rec.data ? fld.key;
  RETURN packet||jsonb_build_object('record',jsonb_build_object('id',rec.id,'revision',rec.revision,'data',clean),
   'fields',fields,'required',EXISTS(SELECT 1 FROM public.team_registry_fields WHERE self_fill AND btrim(coalesce(rec.data->>key,''))=''));
 END IF;

 IF NOT can_read THEN RAISE EXCEPTION 'REGISTRY_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(fld) ORDER BY position,key),'[]') INTO fields FROM public.team_registry_fields fld;
 packet:=packet||jsonb_build_object('fields',fields);
 IF p_action='list' THEN
  IF p_data->>'after' IS NOT NULL THEN after_key:=(p_data->>'after')::uuid; END IF;
  IF coalesce(p_data->>'status','all') NOT IN ('all','linked','unlinked') OR length(coalesce(p_data->>'search',''))>180 THEN RAISE EXCEPTION 'REGISTRY_INVALID_FILTER'; END IF;
  WITH records AS (
   SELECT r.id,r.user_id,r.revision,r.updated_at,r.data->>'full_name' full_name,
    coalesce(r.data->>'full_name',p.full_name,'Cadastro sem nome') display_name,r.emails,
    (SELECT count(*) FROM public.team_registry_fields fld WHERE fld.required AND btrim(coalesce(r.data->>fld.key,''))='') missing
   FROM public.team_member_registry r LEFT JOIN public.profiles p ON p.id=r.user_id
   WHERE r.merged_into IS NULL AND (after_key IS NULL OR r.id>after_key)
    AND (coalesce(p_data->>'status','all')='all' OR (p_data->>'status'='linked')=(r.user_id IS NOT NULL))
    AND (coalesce(p_data->>'search','')='' OR strpos(lower(r.data::text||' '||r.emails::text||' '||coalesce(p.full_name,'')),lower(p_data->>'search'))>0)
   ORDER BY r.id LIMIT 51
  ), numbered AS (SELECT *,row_number() OVER(ORDER BY id) rn FROM records)
  SELECT coalesce(jsonb_agg(to_jsonb(n)-'rn' ORDER BY id) FILTER(WHERE rn<=50),'[]'),count(*)>50,
   max(id::text) FILTER(WHERE rn=50) INTO items,more,next_key FROM numbered n;
  RETURN packet||jsonb_build_object('items',items,'has_more',more,'next_cursor',CASE WHEN more THEN next_key ELSE NULL END);
 END IF;
 IF p_action='read' THEN
  SELECT * INTO STRICT rec FROM public.team_member_registry WHERE id=(p_data->>'id')::uuid;
  RETURN packet||jsonb_build_object('record',to_jsonb(rec),'audit',
   (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id DESC),'[]') FROM
     (SELECT action,field_keys,created_at,id FROM public.team_registry_audit WHERE record_id=rec.id ORDER BY id DESC LIMIT 30) a));
 END IF;

 -- Management can only execute the two reads above. No mutation can fall through.
 IF NOT can_edit THEN RAISE EXCEPTION 'REGISTRY_READ_ONLY' USING ERRCODE='42501'; END IF;
 IF p_action='activate' THEN
  IF jsonb_typeof(p_data->'enabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'REGISTRY_INVALID_REQUEST'; END IF;
  IF (p_data->>'enabled')::boolean AND NOT EXISTS(SELECT 1 FROM public.team_registry_fields WHERE self_fill) THEN RAISE EXCEPTION 'REGISTRY_REQUIRED_FIELDS_NOT_CONFIGURED'; END IF;
  UPDATE public.team_registry_settings SET enabled=(p_data->>'enabled')::boolean WHERE singleton;
  INSERT INTO public.team_registry_audit(actor,action) VALUES(actor,CASE WHEN (p_data->>'enabled')::boolean THEN 'activate' ELSE 'deactivate' END);
  RETURN packet||jsonb_build_object('enabled',(p_data->>'enabled')::boolean);
 END IF;
 IF p_action='users' THEN
  IF length(btrim(coalesce(p_data->>'search','')))<3 OR length(p_data->>'search')>180 THEN RAISE EXCEPTION 'REGISTRY_SEARCH_REQUIRED'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO items FROM (
   SELECT p.id,p.full_name,u.email,a.access_level,r.id registry_id,r.revision registry_revision,(r.id IS NOT NULL) has_record
   FROM public.profiles p JOIN auth.users u ON u.id=p.id LEFT JOIN public.portal_user_access a ON a.user_id=p.id
   LEFT JOIN public.team_member_registry r ON r.user_id=p.id
   WHERE u.email_confirmed_at IS NOT NULL AND (strpos(lower(coalesce(p.full_name,'')),lower(p_data->>'search'))>0 OR strpos(lower(u.email),lower(p_data->>'search'))>0)
   ORDER BY lower(u.email),p.id LIMIT 30
  ) t;
  RETURN packet||jsonb_build_object('items',items);
 END IF;
 IF p_action IN ('link','update') THEN
  -- Serialize linking/imports; also protects source maps and user uniqueness.
  LOCK TABLE public.team_member_registry IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO STRICT rec FROM public.team_member_registry WHERE id=(p_data->>'id')::uuid FOR UPDATE;
  IF rec.merged_into IS NOT NULL THEN RAISE EXCEPTION 'REGISTRY_RECORD_MERGED'; END IF;
  IF (p_data->>'revision')::integer IS DISTINCT FROM rec.revision THEN RAISE EXCEPTION 'REGISTRY_STALE_RECORD'; END IF;
  IF p_action='update' THEN
   clean:=public.team_registry_clean_data(p_data->'data');
   UPDATE public.team_member_registry SET data=data||clean,revision=revision+1,updated_at=now() WHERE id=rec.id RETURNING * INTO rec;
   INSERT INTO public.team_registry_audit(actor,action,record_id,field_keys) VALUES(actor,'update',rec.id,ARRAY(SELECT jsonb_object_keys(clean)));
  ELSE
   target:=(p_data->>'user_id')::uuid;
   IF target IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id WHERE p.id=target AND u.email_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'REGISTRY_USER_INVALID'; END IF;
   SELECT * INTO existing FROM public.team_member_registry WHERE user_id=target AND id<>rec.id FOR UPDATE;
   IF existing.id IS NOT NULL THEN
    IF rec.user_id IS NOT NULL OR p_data->'confirm_merge' IS DISTINCT FROM 'true'::jsonb
     OR (p_data->>'target_revision')::integer IS DISTINCT FROM existing.revision THEN RAISE EXCEPTION 'REGISTRY_MERGE_REVIEW_REQUIRED'; END IF;
    patch:=(SELECT coalesce(jsonb_object_agg(e.key,e.value),'{}') FROM jsonb_each(rec.data) e WHERE btrim(coalesce(existing.data->>e.key,''))='' AND btrim(e.value#>>'{}')<>'');
    UPDATE public.team_member_registry SET data=data||patch,emails=ARRAY(SELECT DISTINCT e FROM unnest(emails||rec.emails) e ORDER BY e),
     link_locked=true,revision=revision+1,updated_at=now() WHERE id=existing.id RETURNING * INTO existing;
    UPDATE public.team_registry_sources SET record_id=existing.id WHERE record_id=rec.id;
    UPDATE public.team_member_registry SET merged_into=existing.id,link_locked=true,revision=revision+1,updated_at=now() WHERE id=rec.id;
    INSERT INTO public.team_registry_audit(actor,action,record_id,field_keys) VALUES(actor,'merge_source',rec.id,ARRAY(SELECT jsonb_object_keys(patch)));
    INSERT INTO public.team_registry_audit(actor,action,record_id,field_keys) VALUES(actor,'merge_target',existing.id,ARRAY(SELECT jsonb_object_keys(patch)));
    rec:=existing;
   ELSE
    UPDATE public.team_member_registry SET user_id=target,link_locked=true,revision=revision+1,updated_at=now() WHERE id=rec.id RETURNING * INTO rec;
    INSERT INTO public.team_registry_audit(actor,action,record_id) VALUES(actor,CASE WHEN target IS NULL THEN 'unlink' ELSE 'link' END,rec.id);
   END IF;
  END IF;
  RETURN packet||jsonb_build_object('record',to_jsonb(rec));
 END IF;

 IF p_action IN ('preview_import','import') THEN
  IF jsonb_typeof(p_data->'fields') IS DISTINCT FROM 'array' OR jsonb_typeof(p_data->'rows') IS DISTINCT FROM 'array'
   OR p_data->>'version' IS DISTINCT FROM '1' OR jsonb_array_length(p_data->'fields') NOT BETWEEN 1 AND 100
   OR jsonb_array_length(p_data->'rows') NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'REGISTRY_INVALID_IMPORT'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'fields') jf GROUP BY jf->>'key' HAVING count(*)>1)
   OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'rows') r GROUP BY r->>'source_key' HAVING count(*)>1) THEN RAISE EXCEPTION 'REGISTRY_DUPLICATE_IMPORT_KEYS'; END IF;
  -- Preview uses supplied definitions without installing them or writing records.
  FOR f IN SELECT value FROM jsonb_array_elements(p_data->'fields') LOOP
   IF coalesce(f->>'key','')!~'^[a-z][a-z0-9_]{0,59}$' OR length(btrim(coalesce(f->>'label',''))) NOT BETWEEN 1 AND 180
    OR coalesce(f->>'kind','') NOT IN ('text','textarea','email','date')
    OR jsonb_typeof(f->'required') IS DISTINCT FROM 'boolean' OR jsonb_typeof(f->'self_fill') IS DISTINCT FROM 'boolean'
    OR ((f->>'required')::boolean AND NOT (f->>'self_fill')::boolean) THEN RAISE EXCEPTION 'REGISTRY_INVALID_FIELD_MAPPING'; END IF;
   IF EXISTS(SELECT 1 FROM public.team_registry_fields WHERE key=f->>'key' AND (kind<>f->>'kind' OR self_fill<>(f->>'self_fill')::boolean OR required<>(f->>'required')::boolean)) THEN
    RAISE EXCEPTION 'REGISTRY_EXISTING_FIELD_CONTRACT_CHANGED'; END IF;
  END LOOP;
  -- Recomputed inside the import transaction; a stale preview never assigns identities.
  LOCK TABLE public.team_member_registry IN SHARE ROW EXCLUSIVE MODE;
  IF p_action='import' THEN
   INSERT INTO public.team_registry_fields(key,label,kind,self_fill,required,position)
    SELECT jf->>'key',btrim(jf->>'label'),jf->>'kind',(jf->>'self_fill')::boolean,(jf->>'required')::boolean,ord::integer
    FROM jsonb_array_elements(p_data->'fields') WITH ORDINALITY t(jf,ord) ON CONFLICT(key) DO NOTHING;
  END IF;
  FOR row_data IN SELECT value FROM jsonb_array_elements(p_data->'rows') LOOP
   row_source_key:=row_data->>'source_key';
   IF length(btrim(coalesce(row_source_key,''))) NOT BETWEEN 1 AND 180 OR jsonb_typeof(row_data->'data') IS DISTINCT FROM 'object'
    OR jsonb_typeof(row_data->'emails') IS DISTINCT FROM 'array' OR jsonb_array_length(row_data->'emails')>10 THEN RAISE EXCEPTION 'REGISTRY_INVALID_ROW'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(row_data->'emails') e WHERE jsonb_typeof(e) IS DISTINCT FROM 'string'
    OR (e#>>'{}')<>lower(btrim(e#>>'{}')) OR (e#>>'{}')!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN RAISE EXCEPTION 'REGISTRY_INVALID_EMAIL'; END IF;
   SELECT coalesce(array_agg(DISTINCT e),'{}') INTO row_emails FROM jsonb_array_elements_text(row_data->'emails') e;
   clean:='{}';
   FOR k,v IN SELECT * FROM jsonb_each(row_data->'data') LOOP
    SELECT value INTO f FROM jsonb_array_elements(p_data->'fields') WHERE value->>'key'=k;
    IF NOT FOUND OR jsonb_typeof(v) IS DISTINCT FROM 'string' OR length(v#>>'{}')>4000 THEN RAISE EXCEPTION 'REGISTRY_INVALID_FIELD'; END IF;
    IF f->>'kind'='date' AND btrim(v#>>'{}')<>'' THEN
     IF (v#>>'{}')!~'^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'REGISTRY_INVALID_DATE'; END IF;
     PERFORM (v#>>'{}')::date;
    END IF;
    IF f->>'kind'='email' AND btrim(v#>>'{}')<>'' AND (v#>>'{}')!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'REGISTRY_INVALID_EMAIL'; END IF;
    clean:=clean||jsonb_build_object(k,btrim(v#>>'{}'));
   END LOOP;
   SELECT coalesce(array_agg(DISTINCT u.id),'{}') INTO matches FROM auth.users u JOIN public.profiles p ON p.id=u.id
    WHERE u.email_confirmed_at IS NOT NULL AND lower(btrim(u.email))=ANY(row_emails);
   ambiguous:=cardinality(matches)>1;
   IF cardinality(matches)=1 THEN
    ambiguous:=EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'rows') other_row
     JOIN auth.users u ON u.id=matches[1]
     WHERE other_row->>'source_key'<>row_source_key AND (other_row->'emails') ? lower(btrim(u.email)));
   END IF;
   target:=CASE WHEN cardinality(matches)=1 AND NOT ambiguous THEN matches[1] ELSE NULL END;
   rec:=NULL; source_id:=NULL;
   SELECT s.record_id INTO source_id FROM public.team_registry_sources s WHERE s.source_key=row_source_key;
   IF source_id IS NOT NULL THEN SELECT * INTO rec FROM public.team_member_registry WHERE id=source_id;
   ELSIF target IS NOT NULL THEN SELECT * INTO rec FROM public.team_member_registry WHERE user_id=target;
   END IF;
   conflicts:=ARRAY(SELECT e.key FROM jsonb_each_text(clean) e WHERE btrim(coalesce(rec.data->>e.key,''))<>'' AND e.value<>rec.data->>e.key);
   patch:=(SELECT coalesce(jsonb_object_agg(e.key,e.value),'{}') FROM jsonb_each(clean) e WHERE btrim(coalesce(rec.data->>e.key,''))='' AND btrim(e.value#>>'{}')<>'');
   IF p_action='import' THEN
    IF rec.id IS NULL THEN
     INSERT INTO public.team_member_registry(user_id,data,emails) VALUES(target,clean,row_emails) RETURNING * INTO rec;
    ELSE
     -- Existing links, including deliberate unlinking, are never overwritten by an import.
     UPDATE public.team_member_registry SET data=data||patch,
      emails=ARRAY(SELECT DISTINCT e FROM unnest(emails||row_emails) e ORDER BY e),revision=revision+1,updated_at=now()
      WHERE id=rec.id RETURNING * INTO rec;
    END IF;
    INSERT INTO public.team_registry_sources(source_key,record_id) VALUES(row_source_key,rec.id) ON CONFLICT DO NOTHING;
    INSERT INTO public.team_registry_audit(actor,action,record_id,field_keys) VALUES(actor,'import',rec.id,ARRAY(SELECT jsonb_object_keys(patch)));
   END IF;
   outcomes:=outcomes||jsonb_build_array(jsonb_build_object('source_key',row_source_key,'record_id',rec.id,'record_name',clean->>'full_name',
    'linked_account',(SELECT jsonb_build_object('name',p.full_name,'email',u.email) FROM public.profiles p JOIN auth.users u ON u.id=p.id
      WHERE p.id=CASE WHEN rec.id IS NULL THEN target ELSE rec.user_id END),
    'match',CASE WHEN ambiguous THEN 'ambiguous' WHEN rec.id IS NOT NULL AND rec.user_id IS NULL THEN 'unlinked' WHEN target IS NULL AND rec.user_id IS NULL THEN 'unlinked' ELSE 'linked' END,
    'conflicting_fields',conflicts));
  END LOOP;
  RETURN packet||jsonb_build_object('outcomes',outcomes,'count',jsonb_array_length(outcomes));
 END IF;
 RAISE EXCEPTION 'REGISTRY_INVALID_ACTION';
END $$;
REVOKE ALL ON FUNCTION public.team_registry(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.team_registry(text,jsonb) TO authenticated;
COMMIT;

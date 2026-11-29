BEGIN;
-- Membership in this private registry mirrors existing portal membership.
-- Does not change access levels, approval, OAuth, Drive or course enrollment.
CREATE OR REPLACE FUNCTION public.team_registry_is_member(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p LEFT JOIN public.portal_user_access a ON a.user_id=p.id
 WHERE p.id=p_user AND p.status='approved' AND CASE
  WHEN a.access_level='management_readonly' THEN false
  WHEN p.role='admin' OR p.member_role='admin' THEN true
  WHEN a.access_level IN ('trainee','member','leader','technician') THEN true
  WHEN a.access_level IN ('public','student') THEN false
  ELSE coalesce(a.portal_internal,true) END);
$$;
REVOKE ALL ON FUNCTION public.team_registry_is_member(uuid) FROM PUBLIC,anon,authenticated;

ALTER TABLE public.team_member_registry ADD COLUMN membership_status text NOT NULL DEFAULT 'active'
 CHECK(membership_status IN ('active','former','mentor','visitor'));

CREATE FUNCTION public.team_registry_ensure_member(p_user uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE created_id uuid;
BEGIN
 IF NOT public.team_registry_is_member(p_user) THEN RETURN NULL; END IF;
 INSERT INTO public.team_member_registry(user_id,data,emails)
 SELECT p.id,CASE WHEN nullif(btrim(p.full_name),'') IS NULL THEN '{}'::jsonb
  ELSE jsonb_build_object('full_name',btrim(p.full_name)) END,
  CASE WHEN u.email_confirmed_at IS NOT NULL AND nullif(btrim(u.email),'') IS NOT NULL
   THEN ARRAY[lower(btrim(u.email))] ELSE ARRAY[]::text[] END
 FROM public.profiles p JOIN auth.users u ON u.id=p.id WHERE p.id=p_user
 ON CONFLICT(user_id) DO NOTHING RETURNING id INTO created_id;
 IF created_id IS NOT NULL THEN
  INSERT INTO public.team_registry_audit(actor,action,record_id)
  VALUES(coalesce(auth.uid(),'00000000-0000-0000-0000-000000000000'::uuid),'provision_member',created_id);
 END IF;
 RETURN coalesce(created_id,(SELECT id FROM public.team_member_registry WHERE user_id=p_user));
END $$;
REVOKE ALL ON FUNCTION public.team_registry_ensure_member(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.team_registry_membership_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='profiles' THEN PERFORM public.team_registry_ensure_member(NEW.id);
 ELSE PERFORM public.team_registry_ensure_member(NEW.user_id); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.team_registry_membership_trigger() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER team_registry_profile_membership
 AFTER INSERT OR UPDATE OF status,role,member_role,full_name ON public.profiles
 FOR EACH ROW EXECUTE FUNCTION public.team_registry_membership_trigger();
CREATE TRIGGER team_registry_access_membership
 AFTER INSERT OR UPDATE OF access_level,portal_internal ON public.portal_user_access
 FOR EACH ROW EXECUTE FUNCTION public.team_registry_membership_trigger();

-- Backfill approved existing members, whether or not present in the spreadsheet.
-- ON CONFLICT preserves imported/edited data and every historical unlinked record.
DO $$ DECLARE member_id uuid; BEGIN
 FOR member_id IN SELECT id FROM public.profiles WHERE public.team_registry_is_member(id) LOOP
  PERFORM public.team_registry_ensure_member(member_id);
 END LOOP;
END $$;

ALTER FUNCTION public.team_registry(text,jsonb) RENAME TO team_registry_before_member_coverage;
REVOKE ALL ON FUNCTION public.team_registry_before_member_coverage(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.team_registry(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE packet jsonb; new_status text; counts jsonb; entries jsonb;
BEGIN
 IF p_action='update' AND p_data ? 'membership_status' THEN
  -- Authorize before locks/writes, using the unchanged original scope.
  packet:=public.team_registry_before_member_coverage('read',jsonb_build_object('id',p_data->'id'));
  IF NOT coalesce((packet->>'can_edit')::boolean,false) THEN
   RAISE EXCEPTION 'REGISTRY_READ_ONLY' USING ERRCODE='42501'; END IF;
  new_status:=p_data->>'membership_status';
  IF jsonb_typeof(p_data->'membership_status') IS DISTINCT FROM 'string'
   OR new_status NOT IN ('active','former','mentor','visitor') THEN RAISE EXCEPTION 'REGISTRY_INVALID_MEMBERSHIP_STATUS'; END IF;
  LOCK TABLE public.team_member_registry IN SHARE ROW EXCLUSIVE MODE;
  -- Original update verifies revision and record state; any error rolls back both edits.
  packet:=public.team_registry_before_member_coverage(p_action,p_data);
  UPDATE public.team_member_registry SET membership_status=new_status WHERE id=(p_data->>'id')::uuid;
  INSERT INTO public.team_registry_audit(actor,action,record_id,field_keys)
   VALUES(auth.uid(),'set_membership_status',(p_data->>'id')::uuid,ARRAY['membership_status']);
  RETURN packet||jsonb_build_object('record',(packet->'record')||jsonb_build_object('membership_status',new_status));
 END IF;
 IF p_action IN ('own_status','own_fill') AND auth.uid() IS NOT NULL THEN
  PERFORM public.team_registry_ensure_member(auth.uid());
 END IF;
 packet:=public.team_registry_before_member_coverage(p_action,p_data);
 IF p_action='list' THEN
  SELECT jsonb_build_object('total',count(*),'linked',count(*) FILTER(WHERE user_id IS NOT NULL),
   'unlinked',count(*) FILTER(WHERE user_id IS NULL),
   'imported',count(*) FILTER(WHERE EXISTS(SELECT 1 FROM public.team_registry_sources s WHERE s.record_id=r.id)))
   INTO counts FROM public.team_member_registry r WHERE merged_into IS NULL;
  SELECT coalesce(jsonb_agg(e.value||jsonb_build_object('membership_status',r.membership_status) ORDER BY e.ord),'[]') INTO entries
  FROM jsonb_array_elements(packet->'items') WITH ORDINALITY e(value,ord)
  JOIN public.team_member_registry r ON r.id=(e.value->>'id')::uuid;
  RETURN packet||jsonb_build_object('items',entries,'counts',counts);
 END IF;
 RETURN packet;
END $$;
REVOKE ALL ON FUNCTION public.team_registry(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.team_registry(text,jsonb) TO authenticated;
COMMIT;

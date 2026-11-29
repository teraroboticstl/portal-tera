BEGIN;
-- Official identity is separate from OAuth metadata and private spreadsheet fields.
ALTER TABLE public.team_member_registry ADD COLUMN official_photo_url text
 CHECK(official_photo_url IS NULL OR official_photo_url ~ '^/api/media/[A-Za-z0-9_-]{10,200}$');

ALTER FUNCTION public.team_registry(text,jsonb) RENAME TO team_registry_before_official_identity;
REVOKE ALL ON FUNCTION public.team_registry_before_official_identity(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.team_registry(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE packet jsonb; photo text; source_photo text;
BEGIN
 IF p_action='update' AND p_data ? 'official_photo_url' THEN
  packet:=public.team_registry_before_official_identity('read',jsonb_build_object('id',p_data->'id'));
  IF NOT coalesce((packet->>'can_edit')::boolean,false) THEN
   RAISE EXCEPTION 'REGISTRY_READ_ONLY' USING ERRCODE='42501'; END IF;
  photo:=nullif(p_data->>'official_photo_url','');
  IF (jsonb_typeof(p_data->'official_photo_url') NOT IN ('string','null'))
   OR (photo IS NOT NULL AND photo !~ '^/api/media/[A-Za-z0-9_-]{10,200}$') THEN
   RAISE EXCEPTION 'REGISTRY_INVALID_PHOTO'; END IF;
  LOCK TABLE public.team_member_registry IN SHARE ROW EXCLUSIVE MODE;
  packet:=public.team_registry_before_official_identity(p_action,p_data);
  UPDATE public.team_member_registry SET official_photo_url=photo WHERE id=(p_data->>'id')::uuid;
  INSERT INTO public.team_registry_audit(actor,action,record_id,field_keys)
   VALUES(auth.uid(),'set_official_photo',(p_data->>'id')::uuid,ARRAY['official_photo_url']);
  RETURN packet||jsonb_build_object('record',(packet->'record')||jsonb_build_object('official_photo_url',photo));
 END IF;
 IF p_action='link' THEN
  -- Authorize before inspecting a source; preserve its photo when merging into a blank target.
  packet:=public.team_registry_before_official_identity('read',jsonb_build_object('id',p_data->'id'));
  source_photo:=packet->'record'->>'official_photo_url';
 END IF;
 packet:=public.team_registry_before_official_identity(p_action,p_data);
 IF p_action='link' AND source_photo IS NOT NULL AND packet->'record'->>'id' IS NOT NULL THEN
  UPDATE public.team_member_registry SET official_photo_url=coalesce(official_photo_url,source_photo)
   WHERE id=(packet->'record'->>'id')::uuid;
 END IF;
 RETURN packet;
END $$;
REVOKE ALL ON FUNCTION public.team_registry(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.team_registry(text,jsonb) TO authenticated;

-- Authenticated profile presentations receive only identity, never the private data JSON.
CREATE FUNCTION public.team_member_identities(p_user_ids uuid[]) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',user_id,'registry_linked',true,
  'registry_name',coalesce(nullif(btrim(data->>'full_name'),''),nullif(btrim(data->>'name'),''),'Membro do Time'),
  'official_photo_url',official_photo_url,'membership_status',membership_status)),'[]'::jsonb)
 FROM public.team_member_registry WHERE auth.uid() IS NOT NULL AND merged_into IS NULL
 AND user_id=ANY(p_user_ids[1:200]);
$$;
REVOKE ALL ON FUNCTION public.team_member_identities(uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.team_member_identities(uuid[]) TO authenticated;

-- Public gallery is opt-in through uploading an official photo. No emails, IDs,
-- account UUIDs, guardians, documents, health data or private notes are projected.
CREATE FUNCTION public.team_member_gallery() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,
  'full_name',coalesce(nullif(btrim(data->>'full_name'),''),nullif(btrim(data->>'name'),''),'Membro do Time'),
  'official_photo_url',official_photo_url,'membership_status',membership_status)
  ORDER BY lower(data->>'full_name'),id),'[]'::jsonb)
 FROM public.team_member_registry WHERE merged_into IS NULL AND official_photo_url IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.team_member_gallery() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_member_gallery() TO anon,authenticated;
COMMIT;

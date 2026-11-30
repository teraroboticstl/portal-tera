BEGIN;
-- Expose only publication flags for existing public counterparts, no audit,
-- account identity, modality assignments or mutation access.
CREATE FUNCTION public.portal_public_navigation() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object(
  'Memorial',coalesce((SELECT visible FROM public.portal_page_visibility WHERE page_key='InternalMemorial'),false),
  'EventGalleryPublic',coalesce((SELECT visible FROM public.portal_page_visibility WHERE page_key='InternalEventGallery'),false));
$$;
REVOKE ALL ON FUNCTION public.portal_public_navigation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_public_navigation() TO anon,authenticated;
COMMIT;

BEGIN;
CREATE OR REPLACE FUNCTION public.finance_member_view_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
  WHERE p.id=auth.uid() AND p.status='approved' AND u.email_confirmed_at IS NOT NULL
   AND public.portal_access_level() IN ('member','leader','management_readonly','technician'));
$$;
REVOKE ALL ON FUNCTION public.finance_member_view_allowed() FROM PUBLIC,anon,authenticated;
-- Preserve the existing named administrator's read scope only at eligible levels.
-- The existing portal_finance wrapper still rejects every non-technician write.
CREATE OR REPLACE FUNCTION public.portal_finance_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
  WHERE p.id=auth.uid() AND p.status='approved' AND u.email_confirmed_at IS NOT NULL
   AND (public.portal_access_level()='technician'
    OR (public.portal_access_level() IN ('member','leader')
     AND lower(u.email)='teraroboticstl@gmail.com' AND public.is_admin())));
$$;
REVOKE ALL ON FUNCTION public.portal_finance_allowed() FROM PUBLIC,anon,authenticated;
COMMIT;

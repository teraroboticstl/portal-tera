BEGIN;
CREATE FUNCTION public.finance_member_view_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(public.portal_finance_allowed(),false) OR EXISTS(
  SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
  WHERE p.id=auth.uid() AND p.status='approved' AND u.email_confirmed_at IS NOT NULL
   AND public.portal_access_level() IN ('member','leader','technician'));
$$;
REVOKE ALL ON FUNCTION public.finance_member_view_allowed() FROM PUBLIC,anon,authenticated;

-- Freeze the tested read implementations without altering the existing finance
-- authorization or exposing their administrative write paths. Every private copy
-- has an explicit read-action guard and no executable grant to clients.
DO $copy$
DECLARE mapping jsonb; item record; pair record; definition text; root_name text;
 anchor text:='IF NOT coalesce(public.portal_finance_allowed(),false) THEN';
BEGIN
 SELECT jsonb_object_agg(proname,'finance_view_impl_'||n::text) INTO mapping
 FROM (SELECT proname,row_number() OVER(ORDER BY proname) AS n FROM pg_proc
  WHERE pronamespace='public'::regnamespace AND (proname='portal_finance' OR proname LIKE 'portal_finance_before_%')
   AND pg_get_function_identity_arguments(oid)='p_action text, p_data jsonb') functions;
 IF mapping IS NULL OR NOT mapping ? 'portal_finance' THEN RAISE EXCEPTION 'FINANCE_VIEW_VERSION_MISMATCH';END IF;
 FOR item IN SELECT key AS name,value AS target FROM jsonb_each_text(mapping) LOOP
  definition:=pg_get_functiondef(('public.'||item.name||'(text,jsonb)')::regprocedure);
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'FINANCE_VIEW_VERSION_MISMATCH: %',item.name;END IF;
  definition:=replace(definition,anchor,'IF p_action NOT IN (''list'',''dashboard'') OR NOT coalesce(public.finance_member_view_allowed(),false) THEN');
  FOR pair IN SELECT key,value FROM jsonb_each_text(mapping) ORDER BY length(key) DESC LOOP
   definition:=replace(definition,'public.'||pair.key||'(','public.'||pair.value||'(');
  END LOOP;
  EXECUTE definition;
  EXECUTE format('REVOKE ALL ON FUNCTION public.%I(text,jsonb) FROM PUBLIC,anon,authenticated',item.target);
 END LOOP;
 root_name:=mapping->>'portal_finance';
 EXECUTE format($body$
 CREATE FUNCTION public.finance_member_read_impl(p_action text,p_data jsonb) RETURNS jsonb
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $sql$ SELECT public.%I(p_action,p_data) $sql$;
 $body$,root_name);
END $copy$;
REVOKE ALL ON FUNCTION public.finance_member_read_impl(text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.portal_finance_view(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE packet jsonb; entries jsonb;
BEGIN
 IF NOT coalesce(public.finance_member_view_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF p_action NOT IN ('list','dashboard') OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>5000
  OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) key WHERE key NOT IN ('year','offset'))
  THEN RAISE EXCEPTION 'FINANCE_READ_ONLY' USING ERRCODE='42501';END IF;
 -- Explicit projection: no audit history, file identifiers, archives or notes.
 packet:=public.finance_member_read_impl(p_action,p_data);
 IF p_action='dashboard' THEN
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,
   'current',packet->'current','history_year',packet->'history_year','months',packet->'months',
   'creditors',packet->'creditors','undated',packet->'undated','modality_costs',packet->'modality_costs');
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',e->'id','fiscal_year',e->'fiscal_year','entry_date',e->'entry_date',
  'financial_status',e->'financial_status','incoming_cents',e->'incoming_cents','outgoing_cents',e->'outgoing_cents',
  'advance_cents',e->'advance_cents','reimbursed_cents',e->'reimbursed_cents','track_advance',e->'track_advance',
  'included',e->'included','voided',e->'voided','details',
   (SELECT jsonb_object_agg(key,value) FROM jsonb_each(e->'details') WHERE key IN ('description','counterparty','nucleus','cost_center','funding','kind','institution_name','supplier')))),'[]')
 INTO entries FROM jsonb_array_elements(packet->'items') e;
 RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'items',entries,'years',packet->'years','summary',packet->'summary');
END $$;
REVOKE ALL ON FUNCTION public.portal_finance_view(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance_view(text,jsonb) TO authenticated;
-- User-approved rule: leadership or the named administrator alone never grants writes.
ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_technician_edit;
REVOKE ALL ON FUNCTION public.portal_finance_before_technician_edit(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF p_action NOT IN ('status','list','dashboard','read','years','archive','close_preview')
  AND public.portal_access_level() IS DISTINCT FROM 'technician' THEN
  RAISE EXCEPTION 'FINANCE_TECHNICIAN_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN public.portal_finance_before_technician_edit(p_action,p_data);
END $$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

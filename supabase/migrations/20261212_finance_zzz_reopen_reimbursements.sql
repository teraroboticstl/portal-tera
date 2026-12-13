BEGIN;
ALTER TABLE public.finance_reimbursements ADD COLUMN voided boolean NOT NULL DEFAULT false,
 ADD COLUMN voided_at timestamptz,ADD COLUMN voided_by uuid,ADD COLUMN void_reason text;
CREATE VIEW public.finance_active_reimbursements AS SELECT * FROM public.finance_reimbursements WHERE NOT voided;
REVOKE ALL ON public.finance_active_reimbursements FROM PUBLIC,anon,authenticated;
-- Every balance uses active payments. Keep request lookups against the complete
-- table so replaying an old request cannot recreate a reversed payment.
DO $patch$
DECLARE f record; definition text;
BEGIN
 FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND (p.proname LIKE 'finance_%' OR p.proname LIKE 'portal_finance%')
  AND strpos(pg_get_functiondef(p.oid),'FROM public.finance_reimbursements')>0 LOOP
  definition:=replace(pg_get_functiondef(f.oid),'FROM public.finance_reimbursements','FROM public.finance_active_reimbursements');
  definition:=replace(definition,'FROM public.finance_active_reimbursements WHERE request_id=','FROM public.finance_reimbursements WHERE request_id=');
  EXECUTE definition;
 END LOOP;
END $patch$;
ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_reopening;
REVOKE ALL ON FUNCTION public.portal_finance_before_reopening(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.finance_entries%ROWTYPE; paid bigint; yr integer; packet jsonb; old_payments jsonb; reason text;
 status_value text;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 status_value:=regexp_replace(translate(upper(btrim(p_data->'details'->>'status')),'ÀÁÂÃ','AAAA'),'[[:space:]]+',' ','g');
 IF p_action IN ('save','reclassify_purchase') AND p_data->>'id' IS NOT NULL
  AND status_value IN ('A REEMBOLSAR','REEMBOLSAR','A COMPENSAR','COMPENSAR') THEN
  FOR yr IN SELECT generate_series(2000,2200) LOOP PERFORM pg_advisory_xact_lock(812612,yr);END LOOP;
  SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
  IF e.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
  IF e.voided THEN RAISE EXCEPTION 'FINANCE_VOIDED';END IF;
  SELECT coalesce(sum(amount_cents),0),coalesce(jsonb_agg(to_jsonb(r)),'[]') INTO paid,old_payments
   FROM public.finance_active_reimbursements r WHERE entry_id=e.id;
  IF paid>0 THEN
   IF EXISTS(SELECT 1 FROM public.finance_periods WHERE fiscal_year=e.fiscal_year)
    OR EXISTS(SELECT 1 FROM public.finance_active_reimbursements r JOIN public.finance_periods p ON p.fiscal_year=extract(year FROM r.payment_date) WHERE r.entry_id=e.id)
    THEN RAISE EXCEPTION 'FINANCE_YEAR_CLOSED';END IF;
   IF p_data->'reopen_confirmed' IS DISTINCT FROM 'true'::jsonb OR (p_data->>'reopen_amount_cents')::bigint IS DISTINCT FROM paid THEN
    RAISE EXCEPTION 'FINANCE_REOPEN_CONFIRM_REQUIRED';END IF;
   reason:=btrim(coalesce(p_data->>'reopen_reason',''));
   IF length(reason) NOT BETWEEN 3 AND 1000 THEN RAISE EXCEPTION 'FINANCE_REOPEN_REASON_REQUIRED';END IF;
   UPDATE public.finance_reimbursements SET voided=true,voided_at=now(),voided_by=auth.uid(),void_reason=reason WHERE entry_id=e.id AND NOT voided;
   INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
    VALUES(auth.uid(),'reverse_reimbursements',e.id,reason,jsonb_build_object('payments',old_payments,'paid_cents',paid),jsonb_build_object('paid_cents',0,'reopened_cents',paid));
  END IF;
  packet:=public.portal_finance_before_reopening(p_action,p_data||jsonb_build_object('details',(p_data->'details')||jsonb_build_object('status','A REEMBOLSAR')));
  RETURN packet||jsonb_build_object('reversed_cents',paid);
 END IF;
 packet:=public.portal_finance_before_reopening(p_action,p_data);
 IF p_action='read' THEN
  packet:=packet||jsonb_build_object('reimbursement_reversals',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY voided_at DESC),'[]') FROM public.finance_reimbursements r WHERE entry_id=(p_data->>'id')::uuid AND voided));
 END IF;
 RETURN packet;
END;
$$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

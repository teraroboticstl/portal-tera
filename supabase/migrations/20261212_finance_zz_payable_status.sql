BEGIN;
ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_payable_status;
REVOKE ALL ON FUNCTION public.portal_finance_before_payable_status(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.finance_entries%ROWTYPE; paid bigint; amount bigint; yr integer; packet jsonb; clean jsonb;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 IF p_action IN ('save','reclassify_purchase') AND p_data->>'id' IS NOT NULL
  AND regexp_replace(translate(upper(btrim(p_data->'details'->>'status')),'ÀÁÂÃ','AAAA'),'\s+',' ','g') IN ('A REEMBOLSAR','REEMBOLSAR') THEN
  -- Same ordered locks as year closing, before the row lock; no payment is erased.
  FOR yr IN SELECT generate_series(2000,2200) LOOP PERFORM pg_advisory_xact_lock(812612,yr);END LOOP;
  SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
  IF e.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
  IF e.voided THEN RAISE EXCEPTION 'FINANCE_VOIDED';END IF;
  clean:=public.finance_details(p_data->'details');
  SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_reimbursements WHERE entry_id=e.id;
  amount:=e.outgoing_cents+e.advance_cents;
  IF amount<=0 OR public.finance_is_in_kind(e.details) THEN RAISE EXCEPTION 'FINANCE_REVIEW_REQUIRED';END IF;
  IF paid>=amount THEN RAISE EXCEPTION 'FINANCE_ALREADY_REIMBURSED';END IF;
  IF length(btrim(coalesce(clean->>'counterparty','')))=0 THEN RAISE EXCEPTION 'FINANCE_CREDITOR_REQUIRED';END IF;
  IF e.details->>'kind'='loan_cash' AND e.advance_cents>0 AND e.outgoing_cents=0 THEN
   packet:=public.portal_finance_before_payable_status('save',p_data||jsonb_build_object('track_advance',true,
    'details',clean||jsonb_build_object('kind','loan_cash','funding','personal_loan')));
  ELSE
   IF e.incoming_cents<>0 OR (e.outgoing_cents>0 AND e.advance_cents>0) THEN RAISE EXCEPTION 'FINANCE_REVIEW_REQUIRED';END IF;
   packet:=public.portal_finance_before_payable_status('reclassify_purchase',p_data||jsonb_build_object('track_advance',true,
    'details',clean||jsonb_build_object('kind','advance','funding','personal_loan')));
  END IF;
  RETURN packet||jsonb_build_object('action',p_action);
 END IF;
 RETURN public.portal_finance_before_payable_status(p_action,p_data);
END;
$$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

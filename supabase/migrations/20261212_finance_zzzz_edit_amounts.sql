BEGIN;
ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_amount_correction;
REVOKE ALL ON FUNCTION public.portal_finance_before_amount_correction(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.finance_entries%ROWTYPE; before_value jsonb; packet jsonb; a jsonb; k text; v jsonb;
 incoming bigint; outgoing bigint; advance bigint; in_kind bigint; paid bigint; reason text; yr integer;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 IF p_action NOT IN ('save','reclassify_purchase') OR p_data->>'id' IS NULL OR NOT p_data ? 'amounts' THEN
  packet:=public.portal_finance_before_amount_correction(p_action,p_data);
  IF p_action='read' THEN
   packet:=packet||jsonb_build_object('amount_corrections',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'created_at',created_at,'reason',h.reason,
    'before_amounts',jsonb_build_object('incoming_cents',before_record->'incoming_cents','outgoing_cents',before_record->'outgoing_cents','advance_cents',before_record->'advance_cents','in_kind_cents',coalesce(before_record->'details'->'in_kind_cents','0'::jsonb)),
    'after_amounts',jsonb_build_object('incoming_cents',after_record->'incoming_cents','outgoing_cents',after_record->'outgoing_cents','advance_cents',after_record->'advance_cents','in_kind_cents',coalesce(after_record->'details'->'in_kind_cents','0'::jsonb))) ORDER BY id DESC),'[]') FROM public.finance_audit h WHERE entry_id=(p_data->>'id')::uuid AND action='correct_amounts'));
  END IF;
  RETURN packet;
 END IF;
 a:=p_data->'amounts';
 IF jsonb_typeof(a) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_each(a))<>4 THEN RAISE EXCEPTION 'FINANCE_INVALID_AMOUNT';END IF;
 FOR k,v IN SELECT * FROM jsonb_each(a) LOOP
  IF k NOT IN ('incoming_cents','outgoing_cents','advance_cents','in_kind_cents') OR jsonb_typeof(v) IS DISTINCT FROM 'number'
   OR v::text !~ '^[0-9]+$' OR (v::text)::numeric>100000000000 THEN RAISE EXCEPTION 'FINANCE_INVALID_AMOUNT';END IF;
 END LOOP;
 incoming:=(a->>'incoming_cents')::bigint;outgoing:=(a->>'outgoing_cents')::bigint;
 advance:=(a->>'advance_cents')::bigint;in_kind:=(a->>'in_kind_cents')::bigint;
 FOR yr IN SELECT generate_series(2000,2200) LOOP PERFORM pg_advisory_xact_lock(812612,yr);END LOOP;
 SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
 IF e.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
 IF e.voided THEN RAISE EXCEPTION 'FINANCE_VOIDED';END IF;
 IF incoming=e.incoming_cents AND outgoing=e.outgoing_cents AND advance=e.advance_cents AND in_kind=coalesce((e.details->>'in_kind_cents')::bigint,0) THEN
  RETURN public.portal_finance_before_amount_correction(p_action,p_data-'amounts');
 END IF;
 reason:=btrim(coalesce(p_data->>'amount_correction_reason',''));
 IF length(reason) NOT BETWEEN 3 AND 1000 THEN RAISE EXCEPTION 'FINANCE_AMOUNT_REASON_REQUIRED';END IF;
 -- Changing the amount preserves the existing movement channels. Classification
 -- changes still use the established purchase/reimbursement rules downstream.
 IF incoming+outgoing+advance+in_kind=0 OR (e.incoming_cents=0 AND incoming<>0) OR (e.outgoing_cents=0 AND outgoing<>0)
  OR (e.advance_cents=0 AND advance<>0) OR (NOT e.details ? 'in_kind_cents' AND in_kind<>0)
  OR (e.details->>'kind'='loan_cash' AND incoming<>advance) THEN RAISE EXCEPTION 'FINANCE_AMOUNT_CLASSIFICATION';END IF;
 before_value:=to_jsonb(e);
 UPDATE public.finance_entries SET incoming_cents=incoming,outgoing_cents=outgoing,advance_cents=advance,
  details=CASE WHEN details ? 'in_kind_cents' THEN details||jsonb_build_object('in_kind_cents',in_kind) ELSE details END WHERE id=e.id;
 -- Closed exercises, linked openings, commitments, receipts and permissions keep
 -- their normal guards; any downstream rejection rolls the complete edit back.
 packet:=public.portal_finance_before_amount_correction(p_action,p_data-'amounts');
 SELECT * INTO STRICT e FROM public.finance_entries WHERE id=e.id;
 SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_active_reimbursements WHERE entry_id=e.id;
 IF paid>e.advance_cents THEN RAISE EXCEPTION 'FINANCE_AMOUNT_BELOW_REIMBURSED';END IF;
 IF e.advance_cents>0 AND e.track_advance THEN
  UPDATE public.finance_entries SET details=details||jsonb_build_object('status',CASE WHEN paid>=advance_cents THEN 'REEMBOLSADO' WHEN paid>0 THEN 'REEMBOLSO PARCIAL' ELSE 'A REEMBOLSAR' END) WHERE id=e.id RETURNING * INTO e;
 END IF;
 INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
  VALUES(auth.uid(),'correct_amounts',e.id,reason,before_value,to_jsonb(e));
 RETURN packet||jsonb_build_object('entry',to_jsonb(e),'amounts_corrected',true);
END;
$$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

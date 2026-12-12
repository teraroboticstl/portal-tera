BEGIN;
ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_total_reimbursement;
REVOKE ALL ON FUNCTION public.portal_finance_before_total_reimbursement(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE item jsonb; r public.finance_entries%ROWTYPE; existing public.finance_reimbursements%ROWTYPE;
 total bigint:=0; balance bigint; paid bigint; matches integer:=0; n integer; payment date;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF p_action IS DISTINCT FROM 'reimburse_total' THEN RETURN public.portal_finance_before_total_reimbursement(p_action,p_data);END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR jsonb_typeof(p_data->'items') IS DISTINCT FROM 'array'
  OR octet_length(p_data::text)>100000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 n:=jsonb_array_length(p_data->'items');payment:=(p_data->>'payment_date')::date;
 IF n NOT BETWEEN 1 AND 200 OR payment IS NULL OR extract(year FROM payment) NOT BETWEEN 2000 AND 2200
  OR (p_data->>'total_cents')::bigint IS NULL OR (p_data->>'total_cents')::bigint<=0
  OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(p_data->'items'))<>n
  OR (SELECT count(DISTINCT value->>'request_id') FROM jsonb_array_elements(p_data->'items'))<>n THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 -- Lock every selected entry in a consistent order before checking any balance.
 PERFORM 1 FROM public.finance_entries WHERE id IN (SELECT (value->>'id')::uuid FROM jsonb_array_elements(p_data->'items')) ORDER BY id FOR UPDATE;
 FOR item IN SELECT value FROM jsonb_array_elements(p_data->'items') LOOP
  SELECT * INTO STRICT r FROM public.finance_entries WHERE id=(item->>'id')::uuid;
  IF (item->>'request_id')::uuid IS NULL OR (item->>'balance_cents')::bigint IS NULL OR (item->>'balance_cents')::bigint<=0 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  SELECT * INTO existing FROM public.finance_reimbursements WHERE request_id=(item->>'request_id')::uuid;
  IF FOUND THEN
   IF existing.entry_id<>r.id OR existing.amount_cents<>(item->>'balance_cents')::bigint OR existing.payment_date<>payment THEN RAISE EXCEPTION 'FINANCE_BATCH_CHANGED';END IF;
   matches:=matches+1;total:=total+existing.amount_cents;CONTINUE;
  END IF;
  IF r.revision IS DISTINCT FROM (item->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
  IF r.voided OR NOT r.included OR NOT r.track_advance OR r.advance_cents<=0 THEN RAISE EXCEPTION 'FINANCE_NOT_REIMBURSABLE';END IF;
  SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_reimbursements WHERE entry_id=r.id;
  balance:=r.advance_cents-paid;
  IF balance<=0 OR balance IS DISTINCT FROM (item->>'balance_cents')::bigint THEN RAISE EXCEPTION 'FINANCE_BATCH_CHANGED';END IF;
  total:=total+balance;
 END LOOP;
 IF total IS DISTINCT FROM (p_data->>'total_cents')::bigint OR (matches>0 AND matches<>n) THEN RAISE EXCEPTION 'FINANCE_BATCH_CHANGED';END IF;
 IF matches=0 THEN
  FOR item IN SELECT value FROM jsonb_array_elements(p_data->'items') LOOP
   PERFORM public.portal_finance_before_total_reimbursement('reimburse',jsonb_build_object('id',item->>'id','revision',item->'revision',
    'request_id',item->>'request_id','amount_cents',item->'balance_cents','payment_date',payment,'notes',left(coalesce(p_data->>'notes','Reembolso total confirmado no painel'),1000)));
  END LOOP;
 END IF;
 RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'count',n,'total_cents',total,'already_recorded',matches=n);
END $$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

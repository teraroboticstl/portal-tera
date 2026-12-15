BEGIN;
ALTER TABLE public.finance_reimbursements ADD COLUMN reversed_cents bigint CHECK(reversed_cents>0 AND reversed_cents<=amount_cents);
CREATE TABLE public.finance_reimbursement_reversals(
 request_id uuid PRIMARY KEY,entry_id uuid NOT NULL REFERENCES public.finance_entries(id),
 amount_cents bigint NOT NULL CHECK(amount_cents>0),reason text NOT NULL,
 paid_before bigint NOT NULL,paid_after bigint NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.finance_reimbursement_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_reimbursement_reversals FROM PUBLIC,anon,authenticated;
ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_payment_reversal;
REVOKE ALL ON FUNCTION public.portal_finance_before_payment_reversal(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.finance_entries%ROWTYPE; r public.finance_reimbursements%ROWTYPE;
 previous public.finance_reimbursement_reversals%ROWTYPE; request uuid; amount bigint; paid bigint; remaining bigint; taken bigint;
 yr integer; reason text; before_value jsonb; affected jsonb:='[]'; replacement uuid;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 IF p_action<>'reverse_reimbursement' THEN RETURN public.portal_finance_before_payment_reversal(p_action,p_data);END IF;
 request:=(p_data->>'request_id')::uuid;amount:=(p_data->>'amount_cents')::bigint;reason:=btrim(coalesce(p_data->>'reason',''));
 IF request IS NULL OR amount IS NULL OR amount<=0 OR amount>100000000000 OR length(reason) NOT BETWEEN 3 AND 1000
  OR p_data->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'FINANCE_REVERSAL_INVALID';END IF;
 FOR yr IN SELECT generate_series(2000,2200) LOOP PERFORM pg_advisory_xact_lock(812612,yr);END LOOP;
 SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
 SELECT * INTO previous FROM public.finance_reimbursement_reversals WHERE request_id=request;
 IF FOUND THEN
  IF previous.entry_id<>e.id OR previous.amount_cents<>amount OR previous.reason<>reason THEN RAISE EXCEPTION 'FINANCE_REVERSAL_CHANGED';END IF;
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',e.id,'reversed_cents',previous.amount_cents,'paid_cents',previous.paid_after,'already_recorded',true);
 END IF;
 IF e.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
 IF e.voided OR NOT e.included THEN RAISE EXCEPTION 'FINANCE_NOT_REVERSIBLE';END IF;
 IF EXISTS(SELECT 1 FROM public.finance_periods WHERE fiscal_year=e.fiscal_year) THEN RAISE EXCEPTION 'FINANCE_YEAR_CLOSED';END IF;
 SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_active_reimbursements WHERE entry_id=e.id;
 IF paid<=0 OR amount>paid THEN RAISE EXCEPTION 'FINANCE_EXCESS_REVERSAL';END IF;
 IF paid IS DISTINCT FROM (p_data->>'paid_cents')::bigint THEN RAISE EXCEPTION 'FINANCE_REVERSAL_CHANGED';END IF;
 before_value:=to_jsonb(e);remaining:=amount;
 -- Apply to the newest valid payments first. Partial reversal preserves the
 -- complete original and creates an active remainder on its original cash date.
 FOR r IN SELECT * FROM public.finance_reimbursements WHERE entry_id=e.id AND NOT voided ORDER BY payment_date DESC,created_at DESC,id DESC FOR UPDATE LOOP
  EXIT WHEN remaining=0;
  IF EXISTS(SELECT 1 FROM public.finance_periods WHERE fiscal_year=extract(year FROM r.payment_date)) THEN RAISE EXCEPTION 'FINANCE_YEAR_CLOSED';END IF;
  taken:=least(remaining,r.amount_cents);replacement:=NULL;
  UPDATE public.finance_reimbursements SET voided=true,voided_at=now(),voided_by=auth.uid(),void_reason=reason,reversed_cents=taken WHERE id=r.id;
  IF taken<r.amount_cents THEN
   INSERT INTO public.finance_reimbursements(request_id,entry_id,payment_date,amount_cents,notes,created_by)
    VALUES(gen_random_uuid(),e.id,r.payment_date,r.amount_cents-taken,r.notes||' | Saldo remanescente após estorno parcial do pagamento '||r.id::text,auth.uid()) RETURNING id INTO replacement;
  END IF;
  affected:=affected||jsonb_build_array(jsonb_build_object('payment_id',r.id,'original_cents',r.amount_cents,'reversed_cents',taken,'remaining_payment_id',replacement));
  remaining:=remaining-taken;
 END LOOP;
 IF remaining<>0 THEN RAISE EXCEPTION 'FINANCE_REVERSAL_CHANGED';END IF;
 UPDATE public.finance_entries SET revision=revision+1,updated_by=auth.uid(),updated_at=now(),
  details=details||jsonb_build_object('status',CASE WHEN paid-amount=0 THEN 'A REEMBOLSAR' ELSE 'REEMBOLSO PARCIAL' END) WHERE id=e.id RETURNING * INTO e;
 INSERT INTO public.finance_reimbursement_reversals(request_id,entry_id,amount_cents,reason,paid_before,paid_after,created_by)
  VALUES(request,e.id,amount,reason,paid,paid-amount,auth.uid());
 INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
  VALUES(auth.uid(),'reverse_reimbursement_amount',e.id,reason,jsonb_build_object('entry',before_value,'paid_cents',paid),jsonb_build_object('entry',to_jsonb(e),'paid_cents',paid-amount,'reversed_cents',amount,'payments',affected,'request_id',request));
 RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',e.id,'reversed_cents',amount,'paid_cents',paid-amount,'already_recorded',false);
END;
$$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

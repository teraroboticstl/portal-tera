BEGIN;
-- Preserve original imports and amounts. Repair only explicit, unpaid personal
-- purchases mistakenly posted as cash expenses; never infer debt from status alone.
DO $$ DECLARE r public.finance_entries%ROWTYPE; before_value jsonb; BEGIN
 FOR r IN SELECT e.* FROM public.finance_entries e WHERE source_hash IS NULL AND NOT voided
  AND details->>'kind'='expense' AND details->>'funding'='personal_loan'
  AND upper(details->>'status') ~ '(PAGAR|REEMBOLSAR)' AND incoming_cents=0 AND outgoing_cents>0 AND advance_cents=0
  AND NOT EXISTS(SELECT 1 FROM public.finance_reimbursements p WHERE p.entry_id=e.id)
  FOR UPDATE LOOP
  before_value:=to_jsonb(r);
  UPDATE public.finance_entries SET advance_cents=outgoing_cents,outgoing_cents=0,track_advance=true,
   details=details||'{"kind":"advance","status":"A REEMBOLSAR"}'::jsonb,revision=revision+1,updated_at=now()
   WHERE id=r.id RETURNING * INTO r;
  INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
   VALUES(coalesce(auth.uid(),'00000000-0000-0000-0000-000000000000'::uuid),'repair_personal_purchase',r.id,
    'Compra particular explicitamente a pagar: reclassificada de saída de caixa para dívida, sem alterar o valor nem excluir o registro.',before_value,to_jsonb(r));
 END LOOP;
END $$;

CREATE FUNCTION public.finance_is_in_kind(p_details jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
 SELECT coalesce(p_details->>'kind'='in_kind',false) OR
  regexp_replace(upper(coalesce(p_details->>'status','')),'[^A-Z]','','g') IN ('EMPEAS','EMPECAS','EMSERVIOS','EMSERVICOS');
$$;
CREATE FUNCTION public.finance_record_status(r public.finance_entries,p_paid bigint) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
 SELECT CASE WHEN r.voided THEN 'Cancelado' WHEN NOT r.included THEN 'Aguardando validação'
  WHEN public.finance_is_in_kind(r.details) THEN 'Recebido em bens / serviços'
  WHEN r.advance_cents>0 AND NOT r.track_advance THEN 'Dívida histórica para revisão'
  WHEN r.advance_cents>0 AND p_paid>=r.advance_cents THEN 'Reembolsado'
  WHEN r.advance_cents>0 AND p_paid>0 THEN 'Reembolso parcial'
  WHEN r.advance_cents>0 THEN 'A reembolsar'
  WHEN r.source_hash IS NOT NULL AND upper(r.details->>'status') ~ '(PAGAR|REEMBOLSAR)' AND r.outgoing_cents>0 THEN 'Revisar situação da planilha'
  WHEN r.outgoing_cents>0 THEN 'Pago pelo caixa'
  WHEN r.incoming_cents>0 THEN 'Recebido' ELSE 'Sem movimentação de caixa' END;
$$;
CREATE FUNCTION public.finance_selected(p jsonb) RETURNS SETOF public.finance_entries
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT e.* FROM public.finance_entries e WHERE
 (nullif(p->>'year','') IS NULL OR fiscal_year=(p->>'year')::integer)
 AND (coalesce(p->>'search','')='' OR strpos(lower(details::text),lower(p->>'search'))>0)
 AND (coalesce(p->>'nucleus','')='' OR details->>'nucleus'=p->>'nucleus')
 AND (coalesce(p->>'cost_center','')='' OR details->>'cost_center'=p->>'cost_center')
 AND (coalesce(p->>'funding','')='' OR details->>'funding'=p->>'funding')
 AND (nullif(p->>'from','') IS NULL OR entry_date>=(p->>'from')::date)
 AND (nullif(p->>'to','') IS NULL OR entry_date<=(p->>'to')::date)
 AND (coalesce(p->>'state','')='' OR CASE p->>'state'
  WHEN 'pending' THEN NOT included AND NOT voided WHEN 'voided' THEN voided
  WHEN 'debt' THEN track_advance AND included AND NOT voided AND advance_cents>(SELECT coalesce(sum(amount_cents),0) FROM public.finance_reimbursements x WHERE x.entry_id=e.id)
  ELSE false END);
$$;
REVOKE ALL ON FUNCTION public.finance_is_in_kind(jsonb),public.finance_record_status(public.finance_entries,bigint),public.finance_selected(jsonb) FROM PUBLIC,anon,authenticated;

ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_ledger_fix;
REVOKE ALL ON FUNCTION public.portal_finance_before_ledger_fix(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE packet jsonb; clean jsonb; data_value jsonb:=p_data; r public.finance_entries%ROWTYPE;
 before_value jsonb; paid bigint; amount bigint; target_kind text; incoming bigint; outgoing bigint; entries jsonb;
 as_of date; current_year integer; history_year integer; current_position jsonb; monthly jsonb; creditors jsonb; undated jsonb;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 IF p_action='dashboard' THEN
  as_of:=coalesce(nullif(p_data->>'as_of','')::date,(clock_timestamp() AT TIME ZONE 'America/Cuiaba')::date);
  current_year:=extract(year FROM as_of);history_year:=coalesce(nullif(p_data->>'year','')::integer,current_year);
  IF current_year NOT BETWEEN 2000 AND 2200 OR history_year NOT BETWEEN 2000 AND 2200 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  -- Current position is the current exercise (opening balances already carried
  -- forward), plus all explicitly tracked debts. Never sum annual cash boxes.
  WITH eligible AS (SELECT * FROM public.finance_entries WHERE included AND NOT voided
    AND coalesce(entry_date,make_date(fiscal_year,1,1))<=as_of),
  cash AS (SELECT coalesce(sum(incoming_cents) FILTER(WHERE NOT public.finance_is_in_kind(details)),0) cash_in,
    coalesce(sum(outgoing_cents) FILTER(WHERE NOT public.finance_is_in_kind(details)),0) cash_out FROM eligible WHERE fiscal_year=current_year),
  refunds AS (SELECT coalesce(sum(amount_cents),0) value FROM public.finance_reimbursements WHERE payment_date<=as_of AND extract(year FROM payment_date)=current_year),
  debt AS (SELECT coalesce(sum(advance_cents-(SELECT coalesce(sum(amount_cents),0) FROM public.finance_reimbursements x WHERE x.entry_id=e.id AND x.payment_date<=as_of)),0) value
    FROM eligible e WHERE track_advance)
  SELECT jsonb_build_object('year',current_year,'as_of',as_of,'incoming_cents',cash_in,'outgoing_cents',cash_out,
   'reimbursement_cents',refunds.value,'cash_cents',cash_in-cash_out-refunds.value,'outstanding_cents',debt.value,
   'after_reimbursement_cents',cash_in-cash_out-refunds.value-debt.value,
   'pending_count',(SELECT count(*) FROM public.finance_entries WHERE NOT included AND NOT voided))
   INTO current_position FROM cash CROSS JOIN refunds CROSS JOIN debt;
  WITH balances AS (
   SELECT coalesce(nullif(btrim(e.details->>'counterparty'),''),'Credor não informado') name,
    sum(e.advance_cents-(SELECT coalesce(sum(amount_cents),0) FROM public.finance_reimbursements x WHERE x.entry_id=e.id AND x.payment_date<=as_of)) amount
   FROM public.finance_entries e WHERE e.included AND NOT e.voided AND e.track_advance
    AND coalesce(e.entry_date,make_date(e.fiscal_year,1,1))<=as_of GROUP BY 1)
  SELECT coalesce(jsonb_agg(jsonb_build_object('name',b.name,'outstanding_cents',b.amount) ORDER BY b.amount DESC,b.name),'[]') INTO creditors FROM balances b WHERE b.amount>0;
  WITH months AS (SELECT generate_series(1,12) m),
  movements AS (SELECT extract(month FROM e.entry_date)::integer m,
   coalesce(sum(incoming_cents) FILTER(WHERE NOT public.finance_is_in_kind(details)),0) cash_in,
   coalesce(sum(outgoing_cents) FILTER(WHERE NOT public.finance_is_in_kind(details)),0) cash_out,
   coalesce(sum(advance_cents) FILTER(WHERE track_advance),0) advances
   FROM public.finance_entries e WHERE included AND NOT voided AND fiscal_year=history_year
    AND entry_date IS NOT NULL AND entry_date<=as_of GROUP BY 1),
  refunds AS (SELECT extract(month FROM payment_date)::integer m,sum(amount_cents) amount FROM public.finance_reimbursements
    WHERE extract(year FROM payment_date)=history_year AND payment_date<=as_of GROUP BY 1)
  SELECT jsonb_agg(jsonb_build_object('month',months.m,'incoming_cents',coalesce(cash_in,0),'outgoing_cents',coalesce(cash_out,0),
   'reimbursement_cents',coalesce(refunds.amount,0),'advance_cents',coalesce(advances,0),
   'net_cents',coalesce(cash_in,0)-coalesce(cash_out,0)-coalesce(refunds.amount,0),
   'future',make_date(history_year,months.m,1)>as_of) ORDER BY months.m) INTO monthly
   FROM months LEFT JOIN movements ON movements.m=months.m LEFT JOIN refunds ON refunds.m=months.m;
  SELECT jsonb_build_object('count',count(*),'incoming_cents',coalesce(sum(incoming_cents) FILTER(WHERE NOT public.finance_is_in_kind(details)),0),
   'outgoing_cents',coalesce(sum(outgoing_cents) FILTER(WHERE NOT public.finance_is_in_kind(details)),0)) INTO undated
   FROM public.finance_entries WHERE fiscal_year=history_year AND included AND NOT voided AND entry_date IS NULL;
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'current',current_position,
   'history_year',history_year,'months',monthly,'creditors',creditors,'undated',undated,
   'reviews',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY fiscal_year,source_row),'[]') FROM public.finance_entries e
    WHERE source_hash IS NOT NULL AND NOT voided AND advance_cents=0 AND outgoing_cents>0
     AND upper(details->>'status') ~ '(PAGAR|REEMBOLSAR)'));
 END IF;
 IF p_action='save' THEN
  clean:=public.finance_details(p_data->'details');
  target_kind:=clean->>'kind';
  IF target_kind='expense' AND clean->>'funding'='personal_loan' THEN target_kind:='advance';END IF;
  IF target_kind IN ('advance','loan_cash') THEN
   clean:=clean||jsonb_build_object('funding','personal_loan');
   IF length(btrim(coalesce(clean->>'counterparty','')))=0 THEN RAISE EXCEPTION 'FINANCE_CREDITOR_REQUIRED';END IF;
  END IF;
  clean:=clean||jsonb_build_object('kind',target_kind);
  IF p_data->>'id' IS NOT NULL THEN
   SELECT * INTO STRICT r FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
   IF r.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
   IF r.voided THEN RAISE EXCEPTION 'FINANCE_VOIDED';END IF;
   SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_reimbursements WHERE entry_id=r.id;
   IF r.source_hash IS NULL AND r.details->>'kind' IN ('expense','advance') AND target_kind IN ('expense','advance') THEN
    IF r.incoming_cents<>0 OR (r.outgoing_cents>0 AND r.advance_cents>0) THEN RAISE EXCEPTION 'FINANCE_REVIEW_REQUIRED';END IF;
    IF paid>0 AND target_kind<>'advance' THEN RAISE EXCEPTION 'FINANCE_HAS_REIMBURSEMENTS';END IF;
    amount:=r.outgoing_cents+r.advance_cents;before_value:=to_jsonb(r);
    clean:=clean||jsonb_build_object('status',CASE WHEN target_kind='expense' THEN 'PAGO PELO CAIXA' WHEN paid>=amount THEN 'REEMBOLSADO' WHEN paid>0 THEN 'REEMBOLSO PARCIAL' ELSE 'A REEMBOLSAR' END);
    UPDATE public.finance_entries SET details=clean,outgoing_cents=CASE WHEN target_kind='expense' THEN amount ELSE 0 END,
     advance_cents=CASE WHEN target_kind='advance' THEN amount ELSE 0 END,track_advance=target_kind='advance',
     revision=revision+1,updated_at=now(),updated_by=auth.uid() WHERE id=r.id RETURNING * INTO r;
    INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
     VALUES(auth.uid(),CASE WHEN before_value->'details'->>'kind'=target_kind THEN 'save' ELSE 'reclassify_purchase' END,r.id,
      'Classificação financeira sincronizada com a origem dos recursos; valor, data, vínculo e comprovantes preservados.',before_value,to_jsonb(r));
    RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',r.id,'entry',to_jsonb(r));
   END IF;
   -- Non-purchase types and imported column values keep the original immutable rules.
  ELSE
   clean:=clean||jsonb_build_object('status',CASE WHEN target_kind IN ('advance','loan_cash') THEN 'A REEMBOLSAR' WHEN target_kind='expense' THEN 'PAGO PELO CAIXA' WHEN target_kind='in_kind' THEN 'RECEBIDO EM BENS' ELSE 'RECEBIDO' END);
  END IF;
  data_value:=p_data||jsonb_build_object('details',clean);
 END IF;
 packet:=public.portal_finance_before_ledger_fix(p_action,data_value);
 IF p_action='reimburse' THEN
  SELECT * INTO STRICT r FROM public.finance_entries WHERE id=(p_data->>'id')::uuid;
  SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_reimbursements WHERE entry_id=r.id;
  before_value:=to_jsonb(r);
  UPDATE public.finance_entries SET details=details||jsonb_build_object('status',CASE WHEN paid>=advance_cents THEN 'REEMBOLSADO' ELSE 'REEMBOLSO PARCIAL' END)
   WHERE id=r.id RETURNING * INTO r;
  INSERT INTO public.finance_audit(actor,action,entry_id,before_record,after_record) VALUES(auth.uid(),'sync_reimbursement_status',r.id,before_value,to_jsonb(r));
  packet:=packet||jsonb_build_object('entry',to_jsonb(r));
 END IF;
 IF p_action='read' THEN
  SELECT * INTO STRICT r FROM public.finance_entries WHERE id=(p_data->>'id')::uuid;
  SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_reimbursements WHERE entry_id=r.id;
  RETURN packet||jsonb_build_object('entry',(packet->'entry')||jsonb_build_object('financial_status',public.finance_record_status(r,paid)));
 END IF;
 IF p_action='list' THEN
  SELECT coalesce(jsonb_agg(e.value||jsonb_build_object('financial_status',public.finance_record_status(entry_row,
   coalesce((e.value->>'reimbursed_cents')::bigint,0))) ORDER BY e.ord),'[]') INTO entries
   FROM jsonb_array_elements(packet->'items') WITH ORDINALITY e(value,ord) JOIN public.finance_entries entry_row ON entry_row.id=(e.value->>'id')::uuid;
  SELECT coalesce(sum(incoming_cents),0),coalesce(sum(outgoing_cents),0) INTO incoming,outgoing
   FROM public.finance_selected(p_data) WHERE included AND NOT voided AND NOT public.finance_is_in_kind(details);
  RETURN packet||jsonb_build_object('items',entries,'summary',(packet->'summary')||jsonb_build_object('cash_incoming_cents',incoming,'cash_outgoing_cents',outgoing));
 END IF;
 RETURN packet;
END $$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

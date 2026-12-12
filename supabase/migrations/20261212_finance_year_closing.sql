BEGIN;
CREATE TABLE public.finance_periods(
 fiscal_year integer PRIMARY KEY CHECK(fiscal_year BETWEEN 2000 AND 2199),
 closed_at timestamptz NOT NULL DEFAULT now(),closed_by uuid NOT NULL,snapshot jsonb NOT NULL,
 reason text NOT NULL,opening_entry_id uuid REFERENCES public.finance_entries(id));
CREATE TABLE public.finance_commitments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid UNIQUE NOT NULL,
 kind text NOT NULL CHECK(kind IN ('payable','receivable')),origin_year integer NOT NULL CHECK(origin_year BETWEEN 2000 AND 2199),
 recorded_year integer NOT NULL CHECK(recorded_year BETWEEN 2000 AND 2199),description text NOT NULL,counterparty text NOT NULL,
 amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 100000000000),
 source_entry_id uuid UNIQUE REFERENCES public.finance_entries(id),revision integer NOT NULL DEFAULT 1,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(kind<>'payable' OR source_entry_id IS NOT NULL));
CREATE TABLE public.finance_receipts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid UNIQUE NOT NULL,
 commitment_id uuid NOT NULL REFERENCES public.finance_commitments(id),
 entry_id uuid UNIQUE NOT NULL REFERENCES public.finance_entries(id),payment_date date NOT NULL,
 amount_cents bigint NOT NULL CHECK(amount_cents>0),created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.finance_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_commitments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_periods,public.finance_commitments,public.finance_receipts FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.finance_year_snapshot(y integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('year',y,
 'cash_cents',(SELECT coalesce(sum(incoming_cents-outgoing_cents),0) FROM public.finance_entries WHERE fiscal_year=y AND included AND NOT voided AND NOT public.finance_is_in_kind(details))-
  (SELECT coalesce(sum(amount_cents),0) FROM public.finance_reimbursements WHERE extract(year FROM payment_date)=y),
 'opening_cents',(SELECT coalesce(sum(incoming_cents-outgoing_cents),0) FROM public.finance_entries WHERE fiscal_year=y AND included AND NOT voided AND details->>'kind'='opening'),
 'payable_cents',(SELECT coalesce(sum(e.advance_cents-(SELECT coalesce(sum(amount_cents),0) FROM public.finance_reimbursements WHERE entry_id=e.id AND payment_date<=make_date(y,12,31))),0)
  FROM public.finance_entries e WHERE included AND NOT voided AND track_advance AND
   (fiscal_year<=y OR EXISTS(SELECT 1 FROM public.finance_commitments c WHERE c.source_entry_id=e.id AND c.origin_year<=y))),
 'receivable_cents',(SELECT coalesce(sum(c.amount_cents-(SELECT coalesce(sum(amount_cents),0) FROM public.finance_receipts WHERE commitment_id=c.id AND payment_date<=make_date(y,12,31))),0)
  FROM public.finance_commitments c WHERE c.kind='receivable' AND c.recorded_year<=y),
 'pending_count',(SELECT count(*) FROM public.finance_entries WHERE fiscal_year=y AND NOT included AND NOT voided),
 'historical_debt_review_count',(SELECT count(*) FROM public.finance_entries WHERE fiscal_year=y AND included AND NOT voided AND advance_cents>0 AND NOT track_advance),
 'entry_count',(SELECT count(*) FROM public.finance_entries WHERE fiscal_year=y),
 'entry_revision_sum',(SELECT coalesce(sum(revision),0) FROM public.finance_entries WHERE fiscal_year=y),
 'receipt_count',(SELECT count(*) FROM public.finance_receipts WHERE extract(year FROM payment_date)<=y),
 'commitment_revision_sum',(SELECT coalesce(sum(revision),0) FROM public.finance_commitments WHERE recorded_year<=y),
 'payment_count',(SELECT count(*) FROM public.finance_reimbursements WHERE extract(year FROM payment_date)<=y));
$$;
REVOKE ALL ON FUNCTION public.finance_year_snapshot(integer) FROM PUBLIC,anon,authenticated;

ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_year_closing;
REVOKE ALL ON FUNCTION public.portal_finance_before_year_closing(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE y integer; yr integer; source_year integer; item jsonb; packet jsonb; snapshot_value jsonb; token text;
 e public.finance_entries%ROWTYPE; c public.finance_commitments%ROWTYPE; before_value jsonb;
 amount bigint; paid bigint; balance bigint; payment date; new_id uuid; opening_id uuid; existing_id uuid; request uuid;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 -- All financial writes and closing share ordered year locks. Reads do not modify periods.
 IF p_action IN ('save','validate','void','reclassify_purchase','reimburse','reimburse_total','close_year','commitment_create','commitment_settle','historical_initialize','import') THEN
  FOR yr IN SELECT generate_series(2000,2200) LOOP PERFORM pg_advisory_xact_lock(812612,yr);END LOOP;
 END IF;
 IF p_action='historical_initialize' THEN
  IF EXISTS(SELECT 1 FROM public.finance_periods WHERE fiscal_year IN (2024,2025)) THEN RAISE EXCEPTION 'FINANCE_ALREADY_CLOSED';END IF;
  payment:=(p_data->>'payment_date')::date;
  IF payment IS DISTINCT FROM make_date(2026,10,10) OR jsonb_array_length(p_data->'payables')<>2 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_data->'payables') LOOP
   SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(item->>'id')::uuid FOR UPDATE;
   IF e.fiscal_year<>2026 OR e.source_hash IS NULL OR e.outgoing_cents<=0 OR e.advance_cents<>0 OR e.incoming_cents<>0
    OR NOT e.included OR e.voided OR lower(e.details->>'description') NOT LIKE '%restantes%2025%' THEN RAISE EXCEPTION 'FINANCE_REVIEW_REQUIRED';END IF;
   before_value:=to_jsonb(e);amount:=e.outgoing_cents;
   packet:=public.portal_finance_before_year_closing('reclassify_purchase',jsonb_build_object('id',e.id,'revision',e.revision,
    'details',e.details||jsonb_build_object('kind','advance','funding','personal_loan','notes',coalesce(e.details->>'notes','')||' | Dívida de 2025 transportada. Pagamento consolidado em 10/10/2026 por orientação do responsável, pois a planilha não continha o detalhamento.')));
   SELECT * INTO STRICT e FROM public.finance_entries WHERE id=e.id;
   INSERT INTO public.finance_commitments(request_id,kind,origin_year,recorded_year,description,counterparty,amount_cents,source_entry_id,created_by)
    VALUES(gen_random_uuid(),'payable',2025,2026,e.details->>'description',e.details->>'counterparty',amount,e.id,auth.uid());
   UPDATE public.finance_entries SET entry_date=make_date(2026,1,1),payment_date=payment WHERE id=e.id RETURNING * INTO e;
   PERFORM public.portal_finance_before_year_closing('reimburse',jsonb_build_object('id',e.id,'revision',e.revision,'request_id',gen_random_uuid(),'amount_cents',amount,'payment_date',payment,
    'notes','Compensação consolidada de restos a pagar de 2025, data definida pelo responsável para substituir controle manual sem detalhamento.'));
   INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
    SELECT auth.uid(),'legacy_carry_settled',e.id,'Preservado efeito no caixa; saída sem data substituída por compensação consolidada autorizada.',before_value,to_jsonb(x) FROM public.finance_entries x WHERE x.id=e.id;
  END LOOP;
  SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(p_data->>'opening_id')::uuid FOR UPDATE;
  IF e.fiscal_year<>2026 OR e.source_hash IS NULL OR e.incoming_cents<=0 OR e.outgoing_cents<>0 OR NOT e.included OR e.voided
   OR lower(e.details->>'description') NOT LIKE '%saldo%2025%' THEN RAISE EXCEPTION 'FINANCE_REVIEW_REQUIRED';END IF;
  IF e.incoming_cents IS DISTINCT FROM (public.finance_year_snapshot(2025)->>'cash_cents')::bigint THEN RAISE EXCEPTION 'FINANCE_OPENING_MISMATCH';END IF;
  opening_id:=e.id;before_value:=to_jsonb(e);
  UPDATE public.finance_entries SET entry_date=make_date(2026,1,1),details=details||jsonb_build_object('kind','opening','status','SALDO INICIAL','notes',coalesce(details->>'notes','')||' | Saldo final de 2025 transportado para abertura de 2026; não representa nova arrecadação.'),revision=revision+1,updated_by=auth.uid(),updated_at=now() WHERE id=e.id RETURNING * INTO e;
  INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record) VALUES(auth.uid(),'legacy_opening',e.id,'Saldo inicial identificado sem duplicar a entrada já importada.',before_value,to_jsonb(e));
  FOR yr IN SELECT generate_series(2024,2025) LOOP
   snapshot_value:=public.finance_year_snapshot(yr)||jsonb_build_object('legacy',true,'candidates',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'description',details->>'description','date',entry_date,'incoming_cents',incoming_cents,'outgoing_cents',outgoing_cents)),'[]') FROM public.finance_entries WHERE fiscal_year=yr AND (lower(details->>'description') LIKE '%saldo%' OR lower(details->>'description') LIKE '%restantes%')));
   INSERT INTO public.finance_periods(fiscal_year,closed_by,snapshot,reason,opening_entry_id) VALUES(yr,auth.uid(),snapshot_value,'Exercício histórico encerrado por orientação do responsável. Valores originais e dívidas históricas não conciliadas preservados; não se presume nova dívida por somar empréstimos antigos.',CASE WHEN yr=2025 THEN opening_id ELSE NULL END);
  END LOOP;
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true);
 END IF;
 IF p_action IN ('years','close_preview','close_year') THEN
  y:=coalesce((p_data->>'year')::integer,extract(year FROM (clock_timestamp() AT TIME ZONE 'America/Cuiaba'))::integer);
  IF y NOT BETWEEN 2000 AND 2199 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  snapshot_value:=public.finance_year_snapshot(y);token:=md5(snapshot_value::text);
  IF p_action='close_year' THEN
   IF EXISTS(SELECT 1 FROM public.finance_periods WHERE fiscal_year=y) THEN RAISE EXCEPTION 'FINANCE_ALREADY_CLOSED';END IF;
   IF y>extract(year FROM (clock_timestamp() AT TIME ZONE 'America/Cuiaba')) OR EXISTS(SELECT 1 FROM public.finance_periods WHERE fiscal_year=y+1) THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
   IF EXISTS(SELECT 1 FROM public.finance_entries x WHERE x.fiscal_year<y AND NOT EXISTS(SELECT 1 FROM public.finance_periods p WHERE p.fiscal_year=x.fiscal_year)) THEN RAISE EXCEPTION 'FINANCE_CLOSE_PREVIOUS';END IF;
   IF p_data->>'token' IS DISTINCT FROM token OR p_data->>'confirm' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
   IF (snapshot_value->>'pending_count')::integer>0 AND p_data->>'exclude_pending' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'FINANCE_PENDING_REVIEW';END IF;
   IF EXISTS(SELECT 1 FROM public.finance_entries WHERE fiscal_year=y+1 AND NOT voided AND (details->>'kind'='opening' OR lower(details->>'description') LIKE '%saldo%'||y::text||'%')) THEN RAISE EXCEPTION 'FINANCE_OPENING_EXISTS';END IF;
   amount:=(snapshot_value->>'cash_cents')::bigint;
   INSERT INTO public.finance_entries(request_id,fiscal_year,entry_date,details,incoming_cents,outgoing_cents,created_by,updated_by)
    VALUES(gen_random_uuid(),y+1,make_date(y+1,1,1),jsonb_build_object('kind','opening','funding','team','description','Saldo inicial de '||(y+1)::text||' — fechamento de '||y::text,'counterparty','Caixa do time','status','SALDO INICIAL','notes','Saldo transportado automaticamente. Não representa nova arrecadação nem nova compra.'),greatest(amount,0),greatest(-amount,0),auth.uid(),auth.uid()) RETURNING id INTO opening_id;
   INSERT INTO public.finance_periods(fiscal_year,closed_by,snapshot,reason,opening_entry_id) VALUES(y,auth.uid(),snapshot_value,'Fechamento manual confirmado. Restos permanecem vinculados à origem; compensações são movimentações do ano em que ocorrerem.',opening_id);
   INSERT INTO public.finance_audit(actor,action,entry_id,reason,after_record) VALUES(auth.uid(),'close_year',opening_id,'Fechamento do exercício '||y::text,snapshot_value);
  END IF;
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'snapshot',snapshot_value,'token',token,
   'periods',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY fiscal_year DESC),'[]') FROM public.finance_periods p),
   'years',(SELECT coalesce(jsonb_agg(ys.y ORDER BY ys.y DESC),'[]') FROM (SELECT DISTINCT fiscal_year y FROM public.finance_entries UNION SELECT extract(year FROM (clock_timestamp() AT TIME ZONE 'America/Cuiaba'))::integer) ys),
   'commitments',(SELECT coalesce(jsonb_agg(to_jsonb(cc)||jsonb_build_object('paid_cents',CASE WHEN cc.kind='payable' THEN (SELECT coalesce(sum(amount_cents),0) FROM public.finance_reimbursements WHERE entry_id=cc.source_entry_id) ELSE (SELECT coalesce(sum(amount_cents),0) FROM public.finance_receipts WHERE commitment_id=cc.id) END) ORDER BY cc.origin_year,cc.created_at),'[]') FROM public.finance_commitments cc));
 END IF;
 IF p_action='commitment_create' THEN
  request:=(p_data->>'request_id')::uuid;
  SELECT id INTO existing_id FROM public.finance_commitments WHERE request_id=request;
  IF FOUND THEN RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',existing_id);END IF;
  y:=(p_data->>'recorded_year')::integer;source_year:=(p_data->>'origin_year')::integer;amount:=(p_data->>'amount_cents')::bigint;
  IF y IS NULL OR source_year IS NULL OR source_year>y OR y NOT BETWEEN 2000 AND 2199 OR source_year NOT BETWEEN 2000 AND 2199 OR amount IS NULL OR amount NOT BETWEEN 1 AND 100000000000 OR request IS NULL
   OR p_data->>'kind' NOT IN ('payable','receivable') OR p_data->>'kind' IS NULL OR length(btrim(coalesce(p_data->>'description',''))) NOT BETWEEN 1 AND 1000 OR length(btrim(coalesce(p_data->>'counterparty',''))) NOT BETWEEN 1 AND 180 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  IF EXISTS(SELECT 1 FROM public.finance_periods WHERE fiscal_year=y) THEN RAISE EXCEPTION 'FINANCE_YEAR_CLOSED';END IF;
  IF p_data->>'kind'='payable' THEN
   packet:=public.portal_finance_before_year_closing('save',jsonb_build_object('request_id',request,'entry_date',make_date(y,1,1),'amount_cents',amount,'details',jsonb_build_object('kind','advance','funding','personal_loan','description',p_data->>'description','counterparty',p_data->>'counterparty','notes','Restos a pagar de '||source_year::text||', reconhecidos em '||y::text||'. Não movimenta o caixa até a compensação.')));
   new_id:=(packet->>'id')::uuid;
  END IF;
  INSERT INTO public.finance_commitments(request_id,kind,origin_year,recorded_year,description,counterparty,amount_cents,source_entry_id,created_by)
   VALUES(request,p_data->>'kind',source_year,y,left(p_data->>'description',1000),left(p_data->>'counterparty',180),amount,new_id,auth.uid()) RETURNING id INTO existing_id;
  INSERT INTO public.finance_audit(actor,action,reason,after_record) VALUES(auth.uid(),'commitment_create','Obrigação sem movimentação de caixa até sua compensação.',jsonb_build_object('commitment_id',existing_id,'amount_cents',amount));
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',existing_id);
 END IF;
 IF p_action='commitment_settle' THEN
  SELECT * INTO STRICT c FROM public.finance_commitments WHERE id=(p_data->>'id')::uuid FOR UPDATE;
  request:=(p_data->>'request_id')::uuid;amount:=(p_data->>'amount_cents')::bigint;payment:=(p_data->>'payment_date')::date;y:=extract(year FROM payment);
  IF payment IS NULL OR request IS NULL OR amount IS NULL OR amount<=0 OR y<c.recorded_year THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  IF EXISTS(SELECT 1 FROM public.finance_periods WHERE fiscal_year=y) THEN RAISE EXCEPTION 'FINANCE_YEAR_CLOSED';END IF;
  IF c.kind='payable' AND EXISTS(SELECT 1 FROM public.finance_reimbursements WHERE request_id=request AND entry_id=c.source_entry_id AND amount_cents=amount AND payment_date=payment) THEN RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',c.id);END IF;
  IF c.kind='receivable' AND EXISTS(SELECT 1 FROM public.finance_receipts WHERE request_id=request AND commitment_id=c.id AND amount_cents=amount AND payment_date=payment) THEN
   RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',c.id);END IF;
  IF c.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
  IF c.kind='payable' THEN
   SELECT * INTO STRICT e FROM public.finance_entries WHERE id=c.source_entry_id FOR UPDATE;
   SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_reimbursements WHERE entry_id=e.id;
  ELSE SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_receipts WHERE commitment_id=c.id;END IF;
  IF amount>c.amount_cents-paid THEN RAISE EXCEPTION 'FINANCE_EXCESS_REIMBURSEMENT';END IF;
  IF c.kind='payable' THEN
   PERFORM public.portal_finance_before_year_closing('reimburse',jsonb_build_object('id',e.id,'revision',e.revision,'request_id',request,'amount_cents',amount,'payment_date',payment,'notes',left(coalesce(p_data->>'notes','Compensação de restos a pagar'),1000)));
  ELSE
   packet:=public.portal_finance_before_year_closing('save',jsonb_build_object('request_id',request,'entry_date',payment,'amount_cents',amount,'details',jsonb_build_object('kind','income','funding','other','description','Recebimento: '||c.description,'counterparty',c.counterparty,'notes','Recebimento de obrigação originada em '||c.origin_year::text||'. '||left(coalesce(p_data->>'notes',''),1000))));
   INSERT INTO public.finance_receipts(request_id,commitment_id,entry_id,payment_date,amount_cents,created_by) VALUES(request,c.id,(packet->>'id')::uuid,payment,amount,auth.uid());
  END IF;
  UPDATE public.finance_commitments SET revision=revision+1 WHERE id=c.id;
  INSERT INTO public.finance_audit(actor,action,reason,after_record) VALUES(auth.uid(),'commitment_settle','Compensação parcial/total de obrigação de exercício anterior.',jsonb_build_object('commitment_id',c.id,'amount_cents',amount,'payment_date',payment));
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',c.id);
 END IF;
 -- A closed origin may receive payments later, but its purchases and amounts remain frozen.
 IF p_action IN ('save','validate','void','reclassify_purchase') THEN
  IF p_data->>'id' IS NOT NULL THEN SELECT fiscal_year INTO STRICT y FROM public.finance_entries WHERE id=(p_data->>'id')::uuid;
  ELSE y:=extract(year FROM (p_data->>'entry_date')::date);END IF;
 ELSIF p_action IN ('reimburse','reimburse_total') THEN y:=extract(year FROM (p_data->>'payment_date')::date);
 ELSE y:=NULL;END IF;
 IF y IS NOT NULL AND EXISTS(SELECT 1 FROM public.finance_periods WHERE fiscal_year=y) THEN RAISE EXCEPTION 'FINANCE_YEAR_CLOSED';END IF;
 IF p_action IN ('save','validate','void','reclassify_purchase') AND EXISTS(SELECT 1 FROM public.finance_periods WHERE opening_entry_id=(p_data->>'id')::uuid) THEN RAISE EXCEPTION 'FINANCE_OPENING_PROTECTED';END IF;
 IF p_action IN ('save','void','reclassify_purchase') AND EXISTS(SELECT 1 FROM public.finance_commitments WHERE source_entry_id=(p_data->>'id')::uuid) THEN RAISE EXCEPTION 'FINANCE_COMMITMENT_PROTECTED';END IF;
 IF p_action IN ('void','save','reclassify_purchase') AND EXISTS(SELECT 1 FROM public.finance_receipts WHERE entry_id=(p_data->>'id')::uuid) THEN RAISE EXCEPTION 'FINANCE_COMMITMENT_PROTECTED';END IF;
 IF p_action='import' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'entries') x WHERE EXISTS(SELECT 1 FROM public.finance_periods p WHERE p.fiscal_year=(x->>'fiscal_year')::integer)) THEN RAISE EXCEPTION 'FINANCE_YEAR_CLOSED';END IF;
 packet:=public.portal_finance_before_year_closing(p_action,p_data);
 IF p_action='list' THEN
  packet:=packet||jsonb_build_object('counterparties',(SELECT coalesce(jsonb_agg(name ORDER BY name),'[]') FROM (SELECT DISTINCT btrim(details->>'counterparty') name FROM public.finance_entries WHERE nullif(btrim(details->>'counterparty'),'') IS NOT NULL) names));
  IF coalesce(p_data->>'counterparty','')<>'' THEN
   packet:=packet||jsonb_build_object('reimbursements',(SELECT coalesce(jsonb_agg(value),'[]') FROM jsonb_array_elements(packet->'reimbursements') x(value) JOIN public.finance_entries entry_row ON entry_row.id=(x.value->>'entry_id')::uuid WHERE lower(btrim(entry_row.details->>'counterparty'))=lower(btrim(p_data->>'counterparty'))));
  END IF;
 END IF;
 IF p_action='dashboard' THEN
  y:=(packet->'current'->>'year')::integer;snapshot_value:=public.finance_year_snapshot(y);
  packet:=packet||jsonb_build_object('current',(packet->'current')||jsonb_build_object('opening_balance_cents',snapshot_value->'opening_cents','receivable_cents',snapshot_value->'receivable_cents'));
 END IF;
 RETURN packet;
END $$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

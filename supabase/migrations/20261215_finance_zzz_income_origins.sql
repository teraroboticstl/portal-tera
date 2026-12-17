BEGIN;
-- Identify SESI separately while retaining the existing institution funding type.
DO $patch$
DECLARE definition text; anchor text:='''supplier'',''document_ref'')';
BEGIN
 definition:=pg_get_functiondef('public.finance_details(jsonb)'::regprocedure);
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'FINANCE_INCOME_VERSION_MISMATCH';END IF;
 EXECUTE replace(definition,anchor,'''supplier'',''document_ref'',''institution_name'')');
END $patch$;

CREATE FUNCTION public.finance_income_bucket(d jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
 SELECT CASE
 WHEN d->>'kind'='loan_cash' THEN 'loan'
 WHEN d->>'kind'='opening' OR (d->>'cost_center'='Saldos de exercícios anteriores' AND upper(coalesce(d->>'description','')) ~ '^SALDO') THEN 'opening'
 WHEN d->>'funding'='institution' AND upper(btrim(coalesce(d->>'institution_name','')))='SESI' THEN 'sesi'
 WHEN d->>'funding'='institution' THEN 'institution'
 WHEN d->>'funding' IN ('campaign','sponsorship','donation') THEN d->>'funding'
 WHEN d->>'funding'='other' THEN 'other'
 ELSE 'unclassified' END;
$$;
REVOKE ALL ON FUNCTION public.finance_income_bucket(jsonb) FROM PUBLIC,anon,authenticated;

-- Use the archived classification before the cost-center reorganization.
-- No creditor name alone is treated as evidence of a donation or sponsorship.
WITH evidence AS (
 SELECT e.id,to_jsonb(e) AS old,e.updated_by,e.details,
  translate(upper(concat_ws(' ',e.details->>'description',e.details->>'counterparty')),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC') AS description,
  translate(upper(coalesce((SELECT a.before_record->'details'->>'cost_center' FROM public.finance_audit a
   WHERE a.entry_id=e.id AND a.action='normalize_cost_centers' ORDER BY a.id LIMIT 1),e.details->>'cost_center','')),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC') AS old_center
 FROM public.finance_entries e WHERE e.incoming_cents>0 AND NOT e.voided AND e.details->>'funding'='historical'
  AND public.finance_income_bucket(e.details)<>'opening' AND coalesce(e.details->>'kind','')<>'loan_cash'
), classified AS (
 SELECT *,CASE
  WHEN description ~ '(^|[^A-Z])SESI([^A-Z]|$)' THEN 'institution'
  WHEN old_center='PATROCINIO' OR description ~ 'PATROCIN' THEN 'sponsorship'
  WHEN old_center IN ('CAMPANHAS','EMPREENDIMENTOS') OR details->>'cost_center'='Campanhas e arrecadação'
   OR description ~ '(CAMPANHA|RIFA|VENDA|LOJINHA|DRINKS|BRIGADEIRO)' THEN 'campaign'
  WHEN old_center='DOACOES' OR description ~ 'DOACAO' THEN 'donation'
  ELSE NULL END AS funding FROM evidence
), changed AS (
 UPDATE public.finance_entries e SET details=e.details||jsonb_build_object('funding',c.funding)
  ||CASE WHEN c.funding='institution' THEN '{"institution_name":"SESI"}'::jsonb ELSE '{}'::jsonb END,
  revision=e.revision+1,updated_at=now()
 FROM classified c WHERE e.id=c.id AND c.funding IS NOT NULL
 RETURNING e.id,e.updated_by,c.old,to_jsonb(e) AS updated
) INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
 SELECT updated_by,'classify_income_origin',id,'Origem da entrada identificada pela descrição e classificação original; valores e caixa preservados.',old,updated FROM changed;

ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_income_origins;
REVOKE ALL ON FUNCTION public.portal_finance_before_income_origins(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.finance_entries%ROWTYPE; before_value jsonb; funding text; institution text; packet jsonb; sources jsonb; y integer; as_of date;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 IF p_action='set_income_origin' THEN
  funding:=p_data->>'funding';institution:=btrim(coalesce(p_data->>'institution_name',''));
  IF funding IS NULL OR funding NOT IN ('campaign','sponsorship','institution','donation','other')
   OR (funding='institution' AND institution NOT IN ('SESI','Outra instituição')) THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
  IF e.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
  IF e.incoming_cents<=0 OR e.advance_cents>0 OR public.finance_income_bucket(e.details) IN ('opening','loan')
   OR EXISTS(SELECT 1 FROM public.finance_receipts WHERE entry_id=e.id) THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  before_value:=to_jsonb(e);
  UPDATE public.finance_entries SET details=(details-'institution_name')||jsonb_build_object('funding',funding)
    ||CASE WHEN funding='institution' THEN jsonb_build_object('institution_name',institution) ELSE '{}'::jsonb END,
   revision=revision+1,updated_by=auth.uid(),updated_at=now() WHERE id=e.id RETURNING * INTO e;
  INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
  VALUES(auth.uid(),'set_income_origin',e.id,'Correção apenas da origem da entrada; valores e fechamento preservados.',before_value,to_jsonb(e));
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',e.id);
 END IF;
 packet:=public.portal_finance_before_income_origins(p_action,p_data);
 IF p_action='dashboard' THEN
  y:=(packet->'current'->>'year')::integer;as_of:=(packet->'current'->>'as_of')::date;
  WITH incoming AS (
   SELECT CASE WHEN EXISTS(SELECT 1 FROM public.finance_receipts r WHERE r.entry_id=fe.id) THEN 'receivable'
    ELSE public.finance_income_bucket(fe.details) END AS category,fe.incoming_cents
   FROM public.finance_entries fe WHERE fe.fiscal_year=y AND fe.included AND NOT fe.voided AND fe.incoming_cents>0
    AND coalesce(fe.entry_date,make_date(fe.fiscal_year,1,1))<=as_of AND NOT public.finance_is_in_kind(fe.details)
  ), totals AS (SELECT category,sum(incoming_cents)::bigint AS amount_cents,count(*) AS records FROM incoming GROUP BY category)
  SELECT coalesce(jsonb_object_agg(category,jsonb_build_object('amount_cents',amount_cents,'count',records)),'{}') INTO sources FROM totals;
  packet:=packet||jsonb_build_object('current',(packet->'current')||jsonb_build_object('income_sources',sources),
   'income_origin_reviews',(SELECT coalesce(jsonb_agg(to_jsonb(fe) ORDER BY fe.fiscal_year DESC,fe.entry_date DESC,fe.id),'[]')
    FROM public.finance_entries fe WHERE fe.incoming_cents>0 AND fe.included AND NOT fe.voided
     AND NOT public.finance_is_in_kind(fe.details) AND public.finance_income_bucket(fe.details)='unclassified'
     AND NOT EXISTS(SELECT 1 FROM public.finance_receipts r WHERE r.entry_id=fe.id)));
 END IF;
 RETURN packet;
END $$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

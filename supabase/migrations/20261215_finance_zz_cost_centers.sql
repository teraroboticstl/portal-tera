BEGIN;
CREATE FUNCTION public.finance_cost_center(value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
 SELECT CASE translate(upper(btrim(coalesce(value,''))),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC')
 WHEN 'PECAS' THEN 'Peças e componentes'
 WHEN 'CONSUMIVEIS' THEN 'Materiais de consumo'
 WHEN 'FERRAMENTAS' THEN 'Ferramentas e equipamentos'
 WHEN 'EQUIPAMENTOS' THEN 'Ferramentas e equipamentos'
 WHEN 'ARENA' THEN 'Arenas e infraestrutura'
 WHEN 'ALIMENTACAO' THEN 'Alimentação'
 WHEN 'VIAGENS' THEN 'Viagens e hospedagem'
 WHEN 'HOSPEDAGEM' THEN 'Viagens e hospedagem'
 WHEN 'AJUDA DE CUSTO' THEN 'Apoio aos membros'
 WHEN 'DECORACAO' THEN 'Comunicação e materiais promocionais'
 WHEN 'BOTONS' THEN 'Comunicação e materiais promocionais'
 WHEN 'LEMBRANCINHAS' THEN 'Comunicação e materiais promocionais'
 WHEN 'MARKETING' THEN 'Comunicação e materiais promocionais'
 WHEN 'PORTIFOLIO' THEN 'Documentação e portfólio'
 WHEN 'PORTFOLIO' THEN 'Documentação e portfólio'
 WHEN 'CURSOS' THEN 'Formação e cursos'
 WHEN 'ACOES SOCIAIS' THEN 'Projetos e ações sociais'
 WHEN 'CAMPANHAS' THEN 'Campanhas e arrecadação'
 WHEN 'EMPREENDIMENTOS' THEN 'Campanhas e arrecadação'
 WHEN 'DOACOES' THEN 'Recursos gerais do time'
 WHEN 'PATROCINIO' THEN 'Recursos gerais do time'
 WHEN 'EMPRESTIMOS' THEN 'Recursos gerais do time'
 WHEN 'ANO ANTERIOR' THEN 'Saldos de exercícios anteriores'
 WHEN 'DIVERSOS' THEN 'Outros / revisão'
 WHEN 'PECAS E COMPONENTES' THEN 'Peças e componentes'
 WHEN 'MATERIAIS DE CONSUMO' THEN 'Materiais de consumo'
 WHEN 'FERRAMENTAS E EQUIPAMENTOS' THEN 'Ferramentas e equipamentos'
 WHEN 'ARENAS E INFRAESTRUTURA' THEN 'Arenas e infraestrutura'
 WHEN 'SEGURANCA E EPIS' THEN 'Segurança e EPIs'
 WHEN 'VIAGENS E HOSPEDAGEM' THEN 'Viagens e hospedagem'
 WHEN 'UNIFORMES' THEN 'Uniformes'
 WHEN 'COMPETICOES E EVENTOS' THEN 'Competições e eventos'
 WHEN 'APOIO AOS MEMBROS' THEN 'Apoio aos membros'
 WHEN 'COMUNICACAO E MATERIAIS PROMOCIONAIS' THEN 'Comunicação e materiais promocionais'
 WHEN 'SOFTWARE E SERVICOS DIGITAIS' THEN 'Software e serviços digitais'
 WHEN 'DOCUMENTACAO E PORTFOLIO' THEN 'Documentação e portfólio'
 WHEN 'FORMACAO E CURSOS' THEN 'Formação e cursos'
 WHEN 'PROJETOS E ACOES SOCIAIS' THEN 'Projetos e ações sociais'
 WHEN 'CAMPANHAS E ARRECADACAO' THEN 'Campanhas e arrecadação'
 WHEN 'RECURSOS GERAIS DO TIME' THEN 'Recursos gerais do time'
 WHEN 'SALDOS DE EXERCICIOS ANTERIORES' THEN 'Saldos de exercícios anteriores'
 WHEN 'OUTROS / REVISAO' THEN 'Outros / revisão'
 ELSE 'Outros / revisão' END;
$$;
REVOKE ALL ON FUNCTION public.finance_cost_center(text) FROM PUBLIC,anon,authenticated;

-- One-time review of historical labels and descriptions. Canonical choices are
-- never inferred again after a technician manually corrects a classification.
CREATE FUNCTION public.finance_initial_cost_center(d jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
DECLARE old text:=translate(upper(btrim(coalesce(d->>'cost_center',''))),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC');
 description text:=translate(upper(coalesce(d->>'description','')),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC');
BEGIN
 IF old='ANO ANTERIOR' OR d->>'kind'='opening' OR description ~ '^(SALDO (DE )?(2023|2024|2025)|RESTANTES A PAGAR DE 2025)' THEN RETURN 'Saldos de exercícios anteriores';END IF;
 IF old IN ('CAMPANHAS','EMPREENDIMENTOS') AND description !~ 'RADIOS COMUNICADORES' THEN RETURN 'Campanhas e arrecadação';END IF;
 IF description ~ '(ASSINATURA|DOMINIO SITE|CREDITO PARA AI STUDIO|APP DE VOZ)' THEN RETURN 'Software e serviços digitais';END IF;
 IF description ~ '(COMBUSTIVEL|GASOLINA|PEDAGIO|^UBER)' THEN RETURN 'Viagens e hospedagem';END IF;
 IF description ~ '(UNIFORME|CAMISETA)' THEN RETURN 'Uniformes';END IF;
 IF description ~ '(BOTONS|BOTTONS|BOTON |LEMBRANCINHA)' THEN RETURN 'Comunicação e materiais promocionais';END IF;
 IF description ~ '(LANCHE|CAFE TREINO|CONFRATERNIZACAO)' THEN RETURN 'Alimentação';END IF;
 IF description ~ '(CADERNO ENGENHARIA|ENCADERNACAO|SCRAPBOOK)' THEN RETURN 'Documentação e portfólio';END IF;
 IF old IN ('','PATROCINIO','EMPRESTIMOS','EMPREENDIMENTOS') THEN
  IF description ~ '(CARRINHO|SOPRADOR TERMICO|RADIOS COMUNICADORES)' THEN RETURN 'Ferramentas e equipamentos';END IF;
  IF description ~ '(PARAFUS|CANTONEIRA|ROLDANA|KIT DE PECAS)' THEN RETURN 'Peças e componentes';END IF;
  IF description ~ '(TINTA SPRAY|ENFORCA GATO|SARRAFO)' THEN RETURN 'Materiais de consumo';END IF;
  IF description ~ '(RIFA|DRINKS|BRIGADEIRO|VENDAS DO TORNEIO)' THEN RETURN 'Campanhas e arrecadação';END IF;
 END IF;
 RETURN public.finance_cost_center(d->>'cost_center');
END $$;
REVOKE ALL ON FUNCTION public.finance_initial_cost_center(jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.finance_normalize_cost_center() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 NEW.details:=NEW.details||jsonb_build_object('cost_center',public.finance_cost_center(NEW.details->>'cost_center'));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.finance_normalize_cost_center() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER finance_normalize_cost_center BEFORE INSERT OR UPDATE OF details ON public.finance_entries
 FOR EACH ROW EXECUTE FUNCTION public.finance_normalize_cost_center();

WITH changed AS (
 UPDATE public.finance_entries e SET details=e.details||jsonb_build_object('cost_center',public.finance_initial_cost_center(e.details)),revision=e.revision+1,updated_at=now()
 FROM (SELECT id,to_jsonb(f) AS old FROM public.finance_entries f) before
 WHERE before.id=e.id AND coalesce(e.details->>'cost_center','') IS DISTINCT FROM public.finance_initial_cost_center(e.details)
 RETURNING e.id,e.updated_by,before.old,to_jsonb(e) AS updated
) INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
 SELECT updated_by,'normalize_cost_centers',id,'Revisão dos centros de custo; valores, origens e arquivos preservados.',old,updated FROM changed;

ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_cost_centers;
REVOKE ALL ON FUNCTION public.portal_finance_before_cost_centers(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.finance_entries%ROWTYPE; before_value jsonb; center text; packet jsonb; costs jsonb; y integer; as_of date;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 IF p_action='set_cost_center' THEN
  IF jsonb_typeof(p_data->'cost_center') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  center:=public.finance_cost_center(p_data->>'cost_center');
  IF center IS DISTINCT FROM p_data->>'cost_center' THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
  IF e.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
  before_value:=to_jsonb(e);
  UPDATE public.finance_entries SET details=details||jsonb_build_object('cost_center',center),revision=revision+1,updated_by=auth.uid(),updated_at=now() WHERE id=e.id RETURNING * INTO e;
  INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
  VALUES(auth.uid(),'set_cost_center',e.id,'Correção apenas do centro de custo; caixa e fechamento preservados.',before_value,to_jsonb(e));
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',e.id);
 END IF;
 packet:=public.portal_finance_before_cost_centers(p_action,p_data);
 IF p_action='dashboard' THEN
  y:=(packet->>'history_year')::integer;as_of:=(packet->'current'->>'as_of')::date;
  WITH purchases AS (
   SELECT fe.*,coalesce(nullif(public.finance_nuclei(fe.details->>'nucleus'),'{}'),ARRAY['Sem modalidade']) AS nuclei
   FROM public.finance_entries fe WHERE fe.fiscal_year=y AND fe.included AND NOT fe.voided
    AND coalesce(fe.entry_date,make_date(fe.fiscal_year,1,1))<=as_of
    AND NOT public.finance_is_in_kind(fe.details) AND coalesce(fe.details->>'kind','') NOT IN ('opening','loan_cash')
    AND NOT EXISTS(SELECT 1 FROM public.finance_commitments c WHERE c.source_entry_id=fe.id)
  ), allocations AS (
   SELECT n.name,
    fe.outgoing_cents/cardinality(fe.nuclei)+CASE WHEN n.ordinality<=fe.outgoing_cents%cardinality(fe.nuclei) THEN 1 ELSE 0 END AS cash,
    fe.advance_cents/cardinality(fe.nuclei)+CASE WHEN n.ordinality<=fe.advance_cents%cardinality(fe.nuclei) THEN 1 ELSE 0 END AS personal
   FROM purchases fe CROSS JOIN LATERAL unnest(fe.nuclei) WITH ORDINALITY n(name,ordinality)
  ), totals AS (SELECT name,sum(cash)::bigint AS cash_cents,sum(personal)::bigint AS personal_cents FROM allocations GROUP BY name)
  SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'cash_cents',cash_cents,'personal_cents',personal_cents,'total_cents',cash_cents+personal_cents) ORDER BY cash_cents+personal_cents DESC,name),'[]') INTO costs FROM totals WHERE cash_cents+personal_cents>0;
  packet:=packet||jsonb_build_object('modality_costs',costs);
 END IF;
 RETURN packet;
END $$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

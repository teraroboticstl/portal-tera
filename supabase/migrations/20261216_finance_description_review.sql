BEGIN;
CREATE FUNCTION public.finance_description_classification(d jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
DECLARE description text:=translate(upper(btrim(coalesce(d->>'description',''))),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC');
 nucleus text:=coalesce(d->>'nucleus',''); center text:=coalesce(d->>'cost_center',''); detected text[]; mentions integer; reason text:='';
BEGIN
 SELECT public.finance_nuclei(string_agg(m[1],'-')),count(*) INTO detected,mentions
 FROM regexp_matches(description,'\m(OBR|FLL|FTC|FRC)\M','g') m;
 IF mentions>cardinality(detected) OR description ~ '(PLA.*CADERNO.*FLL|ROLDANA.*CAIXA FTC)' THEN
  reason:='A descrição mistura itens ou repete modalidades; conferir a abrangência antes de alterar.';
 ELSIF cardinality(detected)>0 THEN nucleus:=array_to_string(detected,'-');
 ELSIF description ~ '\m(BUMPER|BUMPERS|BAMPER)\M' THEN nucleus:='FRC';
 END IF;
 -- Preserve activity context before interpreting individual materials.
 IF description ~ '(LOJINHA|BARRACA.*JEEP)' THEN center:='Campanhas e arrecadação';
 ELSIF center IN ('Campanhas e arrecadação','Projetos e ações sociais','Saldos de exercícios anteriores') THEN NULL;
 ELSIF description ~ '(ABAFADOR.*FITA|CANO.*OCULOS|PLA.*CADERNO.*FLL)' THEN
  reason:=concat_ws(' ',nullif(reason,''),'Compra com finalidades diferentes; conferir o centro de custo predominante.');
 ELSIF description ~ '(^EPI\M|^OCULOS DE PROTECAO$)' THEN center:='Segurança e EPIs';
 ELSIF description ~ '(ASSINATURA|DOMINIO SITE|CREDITO PARA AI STUDIO|APP DE VOZ)' THEN center:='Software e serviços digitais';
 ELSIF description ~ '(LADRILHOS OBR|ARENA (DA )?OBR)' THEN center:='Arenas e infraestrutura';
 ELSIF description ~ '(CADERNO.*ENGENHARIA|ENCADERNACAO|SCRAPBOOK)' THEN center:='Documentação e portfólio';
 ELSIF description ~ '(LEMBRANCINHA|COPOS PERSONALIZADOS|ADESIVOS? (CASE|ROBO)|BANNERS?|BANDEIRA)' THEN center:='Comunicação e materiais promocionais';
 ELSIF description ~ '(SACO DE LIXO.*ECOTERA)' THEN center:='Projetos e ações sociais';
 ELSIF description ~ '(FER(?:R)?AMENTA.*POLICORTE|^ALICATE DE PRESSAO|COPIAS DA CHAVE DO CARRINHO)' THEN center:='Ferramentas e equipamentos';
 ELSIF center IN ('Peças e componentes','Materiais de consumo','Ferramentas e equipamentos') THEN
  IF description ~ '(BMS 4S|MODULOS MULTIPLEXADOR|CELULAS DE BATERIA|ROLAMENT|RODINHAS|PERFIL DE ALUMINIO|CONECTOR WAGO|MACANETA DE FREIO)' THEN center:='Peças e componentes';
  ELSIF description ~ '^(FITA |FITA(S)? ISOLANTE|KIT.*FITAS|[0-9]+ FITAS|[0-9]+ PACOTES DE ZIP|[0-9]+ ROLOS.*PLA|[0-9]+ FILAMENTO|[0-9]+ PAPEIS FOTOGRAFICOS|[0-9]+ PACOTES.*PAPEL FOTO|TINTA MAGENTA|PASTA PARA SOLDAR|LAKE SPRAY)' THEN center:='Materiais de consumo';
  END IF;
 END IF;
 IF description ~ '^(JUNQUEIRA( \(JUAN\))?|JUAN|MERCADO|HIPERFESTA|VARIEDADES|EMBALAGENS|PAPELARIA \(DIVERSOS\)|REGUA DE PEDREIRO.*|CAMPANHA OUTUBRO ROSA)$' THEN
  reason:=concat_ws(' ',nullif(reason,''),'Descrição insuficiente para confirmar a finalidade; conferir o centro de custo.');
 END IF;
 IF nucleus='' AND center<>'Saldos de exercícios anteriores' THEN reason:=concat_ws(' ',nullif(reason,''),'A descrição não identifica a modalidade beneficiada.');END IF;
 IF center='Outros / revisão' THEN reason:=concat_ws(' ',nullif(reason,''),'Centro de custo aguardando definição.');END IF;
 RETURN jsonb_build_object('nucleus',nucleus,'cost_center',center,'review_reason',reason);
END $$;
REVOKE ALL ON FUNCTION public.finance_description_classification(jsonb) FROM PUBLIC,anon,authenticated;

DO $review$
DECLARE e public.finance_entries%ROWTYPE; proposal jsonb; before_value jsonb; reviewed integer:=0; corrected integer:=0; flagged integer:=0;
BEGIN
 FOR e IN SELECT * FROM public.finance_entries ORDER BY id FOR UPDATE LOOP
  reviewed:=reviewed+1;proposal:=public.finance_description_classification(e.details);before_value:=to_jsonb(e);
  IF e.details->>'nucleus' IS DISTINCT FROM proposal->>'nucleus' OR e.details->>'cost_center' IS DISTINCT FROM proposal->>'cost_center' THEN
   UPDATE public.finance_entries SET details=details||jsonb_build_object('nucleus',proposal->>'nucleus','cost_center',proposal->>'cost_center'),revision=revision+1,updated_at=now()
    WHERE id=e.id RETURNING * INTO e;
   INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
    VALUES(e.updated_by,'review_description_classification',e.id,'Modalidade e centro de custo revistos conforme a descrição; valores, datas e compensações preservados.',before_value,to_jsonb(e));
   corrected:=corrected+1;
  END IF;
  IF proposal->>'review_reason'<>'' THEN
   INSERT INTO public.finance_audit(actor,action,entry_id,reason,after_record)
    VALUES(e.updated_by,'classification_review_needed',e.id,proposal->>'review_reason',to_jsonb(e));flagged:=flagged+1;
  END IF;
 END LOOP;
 INSERT INTO public.finance_audit(actor,action,reason,after_record)
 SELECT updated_by,'description_review_summary','Revisão integral das modalidades e centros de custo.',jsonb_build_object('reviewed',reviewed,'corrected',corrected,'flagged',flagged)
 FROM public.finance_entries ORDER BY id LIMIT 1;
END $review$;

ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_description_review;
REVOKE ALL ON FUNCTION public.portal_finance_before_description_review(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.finance_entries%ROWTYPE; packet jsonb; reviews jsonb; pending jsonb;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 IF p_action='confirm_classification_review' THEN
  SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
  IF e.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
  INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
   VALUES(auth.uid(),'classification_reviewed',e.id,'Técnico confirmou a modalidade e o centro de custo.',to_jsonb(e),to_jsonb(e));
  RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',e.id);
 END IF;
 packet:=public.portal_finance_before_description_review(p_action,p_data);
 IF p_action='dashboard' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(fe)||jsonb_build_object('review_reason',a.reason) ORDER BY fe.fiscal_year DESC,fe.entry_date DESC,fe.id),'[]') INTO reviews
   FROM public.finance_entries fe JOIN public.finance_audit a ON a.entry_id=fe.id AND a.action='classification_review_needed'
   WHERE NOT fe.voided AND NOT EXISTS(SELECT 1 FROM public.finance_audit resolved WHERE resolved.entry_id=fe.id AND resolved.action='classification_reviewed' AND resolved.id>a.id);
  packet:=packet||jsonb_build_object('classification_reviews',reviews);
 ELSIF p_action='read' THEN
  SELECT jsonb_build_object('reason',a.reason) INTO pending FROM public.finance_audit a WHERE a.entry_id=(p_data->>'id')::uuid AND a.action='classification_review_needed'
   AND NOT EXISTS(SELECT 1 FROM public.finance_audit resolved WHERE resolved.entry_id=a.entry_id AND resolved.action='classification_reviewed' AND resolved.id>a.id) ORDER BY a.id DESC LIMIT 1;
  packet:=packet||jsonb_build_object('classification_review',pending);
 END IF;
 RETURN packet;
END $$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

BEGIN;
-- Keep the existing string contract, with a stable ordered set of modality tokens.
CREATE FUNCTION public.finance_nuclei(value text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
 WITH tokens AS (
  SELECT DISTINCT unnest(CASE WHEN upper(btrim(coalesce(value,''))) IN ('TODAS','TODOS')
   THEN ARRAY['OBR','FLL','FTC','FRC'] ELSE regexp_split_to_array(upper(btrim(coalesce(value,''))),'[^A-Z0-9]+') END) AS token
 ) SELECT coalesce(array_agg(token ORDER BY coalesce(array_position(ARRAY['OBR','FLL','FTC','FRC'],token),5),token),'{}') FROM tokens WHERE token<>'';
$$;
REVOKE ALL ON FUNCTION public.finance_nuclei(text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.finance_normalize_nuclei() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 NEW.details:=NEW.details||jsonb_build_object('nucleus',array_to_string(public.finance_nuclei(NEW.details->>'nucleus'),'-'));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.finance_normalize_nuclei() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER finance_normalize_nuclei BEFORE INSERT OR UPDATE OF details ON public.finance_entries
 FOR EACH ROW EXECUTE FUNCTION public.finance_normalize_nuclei();

-- Normalize historical combinations without changing source archives, cash or closures.
WITH changed AS (
 UPDATE public.finance_entries e SET details=e.details||jsonb_build_object('nucleus',array_to_string(public.finance_nuclei(e.details->>'nucleus'),'-')),
 revision=e.revision+1,updated_at=now()
 FROM (SELECT id,to_jsonb(f) AS old FROM public.finance_entries f) before
 WHERE before.id=e.id AND coalesce(e.details->>'nucleus','') IS DISTINCT FROM array_to_string(public.finance_nuclei(e.details->>'nucleus'),'-')
 RETURNING e.id,e.updated_by,before.old,to_jsonb(e) AS updated
) INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
 SELECT updated_by,'normalize_modalities',id,'Padronização das modalidades; valores financeiros preservados.',old,updated FROM changed;

DO $patch$
DECLARE definition text; anchor text;
BEGIN
 definition:=pg_get_functiondef('public.portal_finance_before_ledger_fix(text,jsonb)'::regprocedure);
 anchor:='e.details->>''nucleus''=p_data->>''nucleus''';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'FINANCE_MODALITY_VERSION_MISMATCH';END IF;
 EXECUTE replace(definition,anchor,'public.finance_nuclei(e.details->>''nucleus'') @> public.finance_nuclei(p_data->>''nucleus'')');
 definition:=pg_get_functiondef('public.finance_selected(jsonb)'::regprocedure);
 anchor:='details->>''nucleus''=p->>''nucleus''';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'FINANCE_MODALITY_VERSION_MISMATCH';END IF;
 EXECUTE replace(definition,anchor,'public.finance_nuclei(details->>''nucleus'') @> public.finance_nuclei(p->>''nucleus'')');
END $patch$;

ALTER FUNCTION public.portal_finance(text,jsonb) RENAME TO portal_finance_before_modalities;
REVOKE ALL ON FUNCTION public.portal_finance_before_modalities(text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.finance_entries%ROWTYPE; before_value jsonb; selected text[];
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 IF p_action<>'set_modalities' THEN RETURN public.portal_finance_before_modalities(p_action,p_data);END IF;
 IF jsonb_typeof(p_data->'nucleus') IS DISTINCT FROM 'string' OR length(p_data->>'nucleus')>180 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 selected:=public.finance_nuclei(p_data->>'nucleus');
 IF NOT selected <@ ARRAY['OBR','FLL','FTC','FRC'] THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 SELECT * INTO STRICT e FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
 IF e.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
 before_value:=to_jsonb(e);
 UPDATE public.finance_entries SET details=details||jsonb_build_object('nucleus',array_to_string(selected,'-')),
 revision=revision+1,updated_by=auth.uid(),updated_at=now() WHERE id=e.id RETURNING * INTO e;
 INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
 VALUES(auth.uid(),'set_modalities',e.id,'Correção apenas das modalidades; caixa e fechamento preservados.',before_value,to_jsonb(e));
 RETURN jsonb_build_object('actor',auth.uid(),'action',p_action,'allowed',true,'id',e.id);
END $$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

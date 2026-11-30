BEGIN;
CREATE FUNCTION public.portal_finance_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT auth.uid() IS NOT NULL AND NOT coalesce(public.portal_management_reader(),false)
 AND EXISTS(SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
  WHERE p.id=auth.uid() AND p.status='approved' AND u.email_confirmed_at IS NOT NULL
  AND (public.portal_access_level()='technician'
   OR (lower(u.email)='teraroboticstl@gmail.com' AND public.is_admin())));
$$;
REVOKE ALL ON FUNCTION public.portal_finance_allowed() FROM PUBLIC,anon,authenticated;

CREATE TABLE public.finance_imports(
 source_hash text PRIMARY KEY CHECK(source_hash ~ '^[0-9a-f]{64}$'),filename text NOT NULL,
 archive jsonb NOT NULL,catalog jsonb NOT NULL,checks jsonb NOT NULL,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.finance_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid UNIQUE,
 source_hash text REFERENCES public.finance_imports(source_hash),source_key text UNIQUE,
 source_sheet text,source_row integer,fiscal_year integer NOT NULL CHECK(fiscal_year BETWEEN 2000 AND 2200),
 entry_date date,payment_date date,details jsonb NOT NULL,
 incoming_cents bigint NOT NULL DEFAULT 0 CHECK(incoming_cents BETWEEN 0 AND 100000000000),
 outgoing_cents bigint NOT NULL DEFAULT 0 CHECK(outgoing_cents BETWEEN 0 AND 100000000000),
 advance_cents bigint NOT NULL DEFAULT 0 CHECK(advance_cents BETWEEN 0 AND 100000000000),
 included boolean NOT NULL DEFAULT true,track_advance boolean NOT NULL DEFAULT false,
 revision integer NOT NULL DEFAULT 1,voided boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL,updated_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX finance_year_date ON public.finance_entries(fiscal_year,entry_date,id);
CREATE TABLE public.finance_reimbursements(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,
 entry_id uuid NOT NULL REFERENCES public.finance_entries(id),payment_date date NOT NULL,
 amount_cents bigint NOT NULL CHECK(amount_cents>0 AND amount_cents<=100000000000),
 notes text NOT NULL DEFAULT '',created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.finance_attachments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entry_id uuid REFERENCES public.finance_entries(id),
 source_hash text REFERENCES public.finance_imports(source_hash),
 file_id text UNIQUE NOT NULL CHECK(file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
 filename text NOT NULL,mime_type text NOT NULL,size_bytes integer NOT NULL CHECK(size_bytes>0 AND size_bytes<=4194304),
 purpose text NOT NULL CHECK(purpose IN ('receipt','invoice','item','workbook')),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((entry_id IS NOT NULL)::integer+(source_hash IS NOT NULL)::integer=1));
CREATE TABLE public.finance_audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor uuid NOT NULL,action text NOT NULL,
 entry_id uuid REFERENCES public.finance_entries(id),reason text NOT NULL DEFAULT '',before_record jsonb,after_record jsonb,
 created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.finance_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_reimbursements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_imports,public.finance_entries,public.finance_reimbursements,public.finance_attachments,public.finance_audit FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.finance_details(p jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
DECLARE clean jsonb:='{}'; k text; v jsonb;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 FOR k,v IN SELECT * FROM jsonb_each(p) LOOP
  IF k IN ('description','counterparty','nucleus','cost_center','status','funding','kind','notes','supplier','document_ref') THEN
   IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR length(v#>>'{}')>4000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
   clean:=clean||jsonb_build_object(k,btrim(v#>>'{}'));
  END IF;
 END LOOP;
 IF length(coalesce(clean->>'description','')) NOT BETWEEN 1 AND 1000
  OR clean->>'kind' IS NULL OR clean->>'kind' NOT IN ('historical','income','expense','advance','loan_cash','in_kind','opening')
  OR clean->>'funding' IS NULL OR clean->>'funding' NOT IN ('historical','campaign','donation','sponsorship','institution','team','personal_loan','other')
 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 RETURN clean;
END $$;
REVOKE ALL ON FUNCTION public.finance_details(jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.portal_finance(p_action text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=auth.uid();packet jsonb;rec public.finance_entries%ROWTYPE;old_rec jsonb;
 item jsonb;clean jsonb;hash text;new_id uuid;num integer:=0;amount bigint;paid bigint;
 inc bigint;outgoing bigint;advance bigint;year_filter integer;result jsonb;summary jsonb;
BEGIN
 IF NOT coalesce(public.portal_finance_allowed(),false) THEN RAISE EXCEPTION 'FINANCE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>3000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
 packet:=jsonb_build_object('actor',actor,'action',p_action,'allowed',true);
 IF p_action='status' THEN RETURN packet;END IF;
 IF p_action='import' THEN
  hash:=p_data->>'source_hash';
  IF hash IS NULL OR hash !~ '^[0-9a-f]{64}$' OR p_data->'version' IS DISTINCT FROM '1'::jsonb
   OR jsonb_typeof(p_data->'entries') IS DISTINCT FROM 'array' OR jsonb_array_length(p_data->'entries') NOT BETWEEN 1 AND 2000
   OR jsonb_typeof(p_data->'archive') IS DISTINCT FROM 'object' OR jsonb_typeof(p_data->'catalog') IS DISTINCT FROM 'object'
   OR jsonb_typeof(p_data->'checks') IS DISTINCT FROM 'array' OR length(coalesce(p_data->>'filename','')) NOT BETWEEN 1 AND 250
  THEN RAISE EXCEPTION 'FINANCE_IMPORT_INVALID';END IF;
  INSERT INTO public.finance_imports VALUES(hash,p_data->>'filename',p_data->'archive',p_data->'catalog',p_data->'checks',actor,now()) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN packet||jsonb_build_object('imported',0,'already_imported',true);END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(p_data->'entries') LOOP
   clean:=public.finance_details(item);
   IF clean->>'kind'<>'historical' OR clean->>'funding'<>'historical'
    OR left(coalesce(item->>'source_key',''),65)<>hash||':'
    OR jsonb_typeof(item->'included') IS DISTINCT FROM 'boolean' OR jsonb_typeof(item->'track_advance') IS DISTINCT FROM 'boolean'
   THEN RAISE EXCEPTION 'FINANCE_IMPORT_INVALID';END IF;
   INSERT INTO public.finance_entries(source_hash,source_key,source_sheet,source_row,fiscal_year,entry_date,payment_date,details,incoming_cents,outgoing_cents,advance_cents,included,track_advance,created_by,updated_by)
   VALUES(hash,item->>'source_key',item->>'source_sheet',(item->>'source_row')::integer,(item->>'fiscal_year')::integer,
    (item->>'entry_date')::date,(item->>'payment_date')::date,clean,(item->>'incoming_cents')::bigint,(item->>'outgoing_cents')::bigint,
    (item->>'advance_cents')::bigint,(item->>'included')::boolean,(item->>'track_advance')::boolean,actor,actor);
   num:=num+1;
  END LOOP;
  INSERT INTO public.finance_audit(actor,action,reason) VALUES(actor,'import',hash);
  RETURN packet||jsonb_build_object('imported',num,'already_imported',false);
 END IF;
 IF p_action='list' THEN
  year_filter:=nullif(p_data->>'year','')::integer;
  IF length(coalesce(p_data->>'search',''))>180 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
  WITH selected AS (
   SELECT e.*,coalesce((SELECT sum(r.amount_cents) FROM public.finance_reimbursements r WHERE r.entry_id=e.id),0) reimbursed_cents
   FROM public.finance_entries e
   WHERE (year_filter IS NULL OR e.fiscal_year=year_filter)
    AND (coalesce(p_data->>'search','')='' OR strpos(lower(e.details::text),lower(p_data->>'search'))>0)
    AND (coalesce(p_data->>'nucleus','')='' OR e.details->>'nucleus'=p_data->>'nucleus')
    AND (coalesce(p_data->>'cost_center','')='' OR e.details->>'cost_center'=p_data->>'cost_center')
    AND (coalesce(p_data->>'funding','')='' OR e.details->>'funding'=p_data->>'funding')
    AND (coalesce(p_data->>'state','')='' OR CASE p_data->>'state' WHEN 'pending' THEN NOT e.included AND NOT e.voided WHEN 'debt' THEN e.track_advance AND e.included AND NOT e.voided AND e.advance_cents>(SELECT coalesce(sum(r.amount_cents),0) FROM public.finance_reimbursements r WHERE r.entry_id=e.id) WHEN 'voided' THEN e.voided ELSE false END)
    AND (nullif(p_data->>'from','') IS NULL OR e.entry_date>=(p_data->>'from')::date)
    AND (nullif(p_data->>'to','') IS NULL OR e.entry_date<=(p_data->>'to')::date)
  )
  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY coalesce(s.entry_date,make_date(s.fiscal_year,1,1)) DESC,s.source_row DESC NULLS FIRST,s.id) FILTER(WHERE s.rn>coalesce((p_data->>'offset')::integer,0) AND s.rn<=coalesce((p_data->>'offset')::integer,0)+100),'[]'),
   jsonb_build_object('count',count(*),'pending',count(*) FILTER(WHERE NOT included AND NOT voided),
    'incoming_cents',coalesce(sum(incoming_cents) FILTER(WHERE included AND NOT voided),0),
    'outgoing_cents',coalesce(sum(outgoing_cents) FILTER(WHERE included AND NOT voided),0),
    'historical_advance_cents',coalesce(sum(advance_cents) FILTER(WHERE included AND NOT voided),0),
    'outstanding_cents',coalesce(sum(advance_cents-reimbursed_cents) FILTER(WHERE track_advance AND included AND NOT voided),0))
   INTO result,summary FROM (SELECT *,row_number() OVER(ORDER BY coalesce(entry_date,make_date(fiscal_year,1,1)) DESC,source_row DESC NULLS FIRST,id) rn FROM selected) s;
  -- Reimbursements are cash outflows in their payment year, without creating a second expense.
  SELECT coalesce(sum(r.amount_cents),0) INTO paid FROM public.finance_reimbursements r JOIN public.finance_entries e ON e.id=r.entry_id
   WHERE (year_filter IS NULL OR extract(year FROM r.payment_date)=year_filter)
    AND (nullif(p_data->>'from','') IS NULL OR r.payment_date>=(p_data->>'from')::date)
    AND (nullif(p_data->>'to','') IS NULL OR r.payment_date<=(p_data->>'to')::date)
    AND (coalesce(p_data->>'search','')='' OR strpos(lower(e.details::text),lower(p_data->>'search'))>0)
    AND (coalesce(p_data->>'nucleus','')='' OR e.details->>'nucleus'=p_data->>'nucleus')
    AND (coalesce(p_data->>'cost_center','')='' OR e.details->>'cost_center'=p_data->>'cost_center')
    AND (coalesce(p_data->>'funding','')='' OR e.details->>'funding'=p_data->>'funding')
    AND (coalesce(p_data->>'state','')='' OR (p_data->>'state'='debt' AND e.track_advance AND e.included AND NOT e.voided
     AND e.advance_cents>(SELECT coalesce(sum(rr.amount_cents),0) FROM public.finance_reimbursements rr WHERE rr.entry_id=e.id)));
  RETURN packet||jsonb_build_object('items',result,'summary',summary||jsonb_build_object('reimbursement_cash_cents',paid),
   'years',(SELECT coalesce(jsonb_agg(y ORDER BY y DESC),'[]') FROM (SELECT DISTINCT fiscal_year y FROM public.finance_entries UNION SELECT extract(year FROM payment_date)::integer FROM public.finance_reimbursements) ys),
   'imports',(SELECT coalesce(jsonb_agg(jsonb_build_object('source_hash',source_hash,'filename',filename,'catalog',catalog,'checks',checks) ORDER BY created_at),'[]') FROM public.finance_imports),
   'reimbursements',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY payment_date DESC),'[]') FROM public.finance_reimbursements r WHERE year_filter IS NULL OR extract(year FROM payment_date)=year_filter));
 END IF;
 IF p_action='read' THEN
  SELECT * INTO STRICT rec FROM public.finance_entries WHERE id=(p_data->>'id')::uuid;
  RETURN packet||jsonb_build_object('entry',to_jsonb(rec),
   'reimbursements',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY payment_date),'[]') FROM public.finance_reimbursements r WHERE entry_id=rec.id),
   'attachments',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY created_at),'[]') FROM public.finance_attachments a WHERE entry_id=rec.id),
   'audit',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY id DESC),'[]') FROM (SELECT id,action,reason,created_at FROM public.finance_audit WHERE entry_id=rec.id ORDER BY id DESC LIMIT 30) a));
 END IF;
 IF p_action='archive' THEN
  SELECT to_jsonb(i) INTO STRICT result FROM public.finance_imports i WHERE source_hash=p_data->>'source_hash';
  RETURN packet||jsonb_build_object('import',result,'attachments',(SELECT coalesce(jsonb_agg(to_jsonb(a)),'[]') FROM public.finance_attachments a WHERE source_hash=p_data->>'source_hash'));
 END IF;
 IF p_action='save' THEN
  clean:=public.finance_details(p_data->'details');
  IF p_data->>'id' IS NULL THEN
   IF clean->>'kind'='historical' OR clean->>'funding'='historical' OR p_data->>'entry_date' IS NULL OR p_data->>'request_id' IS NULL THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
   amount:=(p_data->>'amount_cents')::bigint;
   IF amount IS NULL OR amount<=0 OR amount>100000000000 THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
   inc:=CASE WHEN clean->>'kind' IN ('income','opening','loan_cash') THEN amount ELSE 0 END;
   outgoing:=CASE WHEN clean->>'kind'='expense' THEN amount ELSE 0 END;
   advance:=CASE WHEN clean->>'kind' IN ('advance','loan_cash') THEN amount ELSE 0 END;
   IF advance>0 AND length(coalesce(clean->>'counterparty',''))=0 THEN RAISE EXCEPTION 'FINANCE_CREDITOR_REQUIRED';END IF;
   IF clean->>'kind'='in_kind' THEN clean:=clean||jsonb_build_object('in_kind_cents',amount);END IF;
   INSERT INTO public.finance_entries(request_id,fiscal_year,entry_date,payment_date,details,incoming_cents,outgoing_cents,advance_cents,track_advance,created_by,updated_by)
   VALUES((p_data->>'request_id')::uuid,extract(year FROM (p_data->>'entry_date')::date),(p_data->>'entry_date')::date,
    nullif(p_data->>'payment_date','')::date,clean,inc,outgoing,advance,advance>0,actor,actor)
   ON CONFLICT(request_id) DO NOTHING RETURNING id INTO new_id;
   IF new_id IS NULL THEN SELECT id INTO STRICT new_id FROM public.finance_entries WHERE request_id=(p_data->>'request_id')::uuid;
   ELSE INSERT INTO public.finance_audit(actor,action,entry_id,after_record) SELECT actor,'create',id,to_jsonb(e) FROM public.finance_entries e WHERE id=new_id;END IF;
   RETURN packet||jsonb_build_object('id',new_id);
  END IF;
 END IF;
 IF p_action IN ('save','validate','void','reimburse') THEN
  SELECT * INTO STRICT rec FROM public.finance_entries WHERE id=(p_data->>'id')::uuid FOR UPDATE;
  old_rec:=to_jsonb(rec);
  IF rec.revision IS DISTINCT FROM (p_data->>'revision')::integer THEN RAISE EXCEPTION 'FINANCE_STALE';END IF;
  IF rec.voided THEN RAISE EXCEPTION 'FINANCE_VOIDED';END IF;
  SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.finance_reimbursements WHERE entry_id=rec.id;
  IF p_action='save' THEN
   IF clean->>'kind' IS DISTINCT FROM rec.details->>'kind' THEN RAISE EXCEPTION 'FINANCE_KIND_IMMUTABLE';END IF;
   -- Amounts of posted records stay immutable; use a cancellation and a replacement.
   IF rec.details ? 'in_kind_cents' THEN clean:=clean||jsonb_build_object('in_kind_cents',rec.details->'in_kind_cents');END IF;
   IF jsonb_typeof(p_data->'track_advance') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'FINANCE_INVALID';END IF;
   IF paid>0 AND p_data->'track_advance'='false'::jsonb THEN RAISE EXCEPTION 'FINANCE_HAS_REIMBURSEMENTS';END IF;
   UPDATE public.finance_entries SET details=clean,track_advance=(p_data->>'track_advance')::boolean WHERE id=rec.id;
  ELSIF p_action='validate' THEN
   IF rec.included THEN RAISE EXCEPTION 'FINANCE_ALREADY_VALIDATED';END IF;
   UPDATE public.finance_entries SET included=true WHERE id=rec.id;
  ELSIF p_action='void' THEN
   IF paid>0 OR length(btrim(coalesce(p_data->>'reason',''))) NOT BETWEEN 3 AND 1000 THEN RAISE EXCEPTION 'FINANCE_CANCELLATION_INVALID';END IF;
   UPDATE public.finance_entries SET voided=true WHERE id=rec.id;
  ELSE
   IF NOT rec.included OR NOT rec.track_advance OR rec.advance_cents<=0 THEN RAISE EXCEPTION 'FINANCE_NOT_REIMBURSABLE';END IF;
   IF EXISTS(SELECT 1 FROM public.finance_reimbursements WHERE request_id=(p_data->>'request_id')::uuid) THEN RETURN packet||jsonb_build_object('id',rec.id);END IF;
   amount:=(p_data->>'amount_cents')::bigint;
   IF amount IS NULL OR amount<=0 OR amount>rec.advance_cents-paid THEN RAISE EXCEPTION 'FINANCE_EXCESS_REIMBURSEMENT';END IF;
   INSERT INTO public.finance_reimbursements(request_id,entry_id,payment_date,amount_cents,notes,created_by)
    VALUES((p_data->>'request_id')::uuid,rec.id,(p_data->>'payment_date')::date,amount,left(coalesce(p_data->>'notes',''),1000),actor);
  END IF;
  UPDATE public.finance_entries SET revision=revision+1,updated_by=actor,updated_at=now() WHERE id=rec.id RETURNING * INTO rec;
  INSERT INTO public.finance_audit(actor,action,entry_id,reason,before_record,after_record)
   VALUES(actor,p_action,rec.id,left(coalesce(p_data->>'reason',''),1000),old_rec,to_jsonb(rec));
  RETURN packet||jsonb_build_object('id',rec.id,'entry',to_jsonb(rec));
 END IF;
 IF p_action='attach' THEN
  INSERT INTO public.finance_attachments(entry_id,source_hash,file_id,filename,mime_type,size_bytes,purpose,created_by)
  VALUES((p_data->>'entry_id')::uuid,p_data->>'source_hash',p_data->>'file_id',left(p_data->>'filename',250),p_data->>'mime_type',(p_data->>'size_bytes')::integer,p_data->>'purpose',actor)
  ON CONFLICT(file_id) DO NOTHING;
  INSERT INTO public.finance_audit(actor,action,entry_id) VALUES(actor,'attach',(p_data->>'entry_id')::uuid);
  RETURN packet;
 END IF;
 RAISE EXCEPTION 'FINANCE_INVALID_ACTION';
END $$;
REVOKE ALL ON FUNCTION public.portal_finance(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_finance(text,jsonb) TO authenticated;
COMMIT;

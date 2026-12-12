BEGIN;
-- Extend both the list/summary query and its complete cash-selection helper.
-- Existing mutation logic and grants remain untouched.
DO $filter$
DECLARE definition text; anchor text;
BEGIN
 definition:=pg_get_functiondef('public.portal_finance_before_ledger_fix(text,jsonb)'::regprocedure);
 anchor:='AND (coalesce(p_data->>''funding'','''')='''' OR e.details->>''funding''=p_data->>''funding'')';
 IF strpos(definition,'p_data->>''counterparty''')=0 THEN
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'FINANCE_FILTER_VERSION_MISMATCH';END IF;
  definition:=replace(definition,anchor,anchor||' AND (coalesce(p_data->>''counterparty'','''')='''' OR lower(btrim(e.details->>''counterparty''))=lower(btrim(p_data->>''counterparty'')))');
  EXECUTE definition;
 END IF;
 definition:=pg_get_functiondef('public.finance_selected(jsonb)'::regprocedure);
 anchor:='AND (coalesce(p->>''funding'','''')='''' OR details->>''funding''=p->>''funding'')';
 IF strpos(definition,'p->>''counterparty''')=0 THEN
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'FINANCE_FILTER_VERSION_MISMATCH';END IF;
  definition:=replace(definition,anchor,anchor||' AND (coalesce(p->>''counterparty'','''')='''' OR lower(btrim(details->>''counterparty''))=lower(btrim(p->>''counterparty'')))');
  EXECUTE definition;
 END IF;
END $filter$;
COMMIT;

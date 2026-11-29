"""Read the authorized workbook; write private import data outside the repository.

Never executes macros, fetches external links, edits the source or prints personal data.
Run with the bundled Python environment containing openpyxl.
"""
import argparse
import collections
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import zipfile

import openpyxl

# Keys are stable; labels are taken verbatim from the actual worksheet headers.
# Administrative assessments/assignments are never exposed by the member's own RPC.
KEYS = [
    'full_name', 'name', 'staff_observations', 'skills', 'current_roles',
    'past_roles', 'competition_history', 'observed_skills', 'improvement_points', 'staff_records',
    'rg', 'rg_issuer', 'cpf', 'birth_date', 'gender', 'nationality', 'birth_place', 'race_color',
    'guardian_names', 'guardian_phone', 'guardian_cpf', 'guardian_rg', 'guardian_email',
    'home_address', 'phone', 'institutional_email', 'personal_email', 'school_class',
    'enrollment_type', 'travel_availability', 'allergies', 'dietary_restrictions',
    'continuous_medication', 'medical_report', 'team_joined_year', 'team_exit_year', 'exit_reason',
]
ADMIN_ONLY = {
    'staff_observations', 'current_roles', 'observed_skills', 'improvement_points',
    'staff_records', 'enrollment_type', 'team_exit_year', 'exit_reason',
}
LONG_TEXT = {
    'staff_observations', 'skills', 'current_roles', 'past_roles', 'competition_history',
    'observed_skills', 'improvement_points', 'staff_records', 'home_address', 'guardian_names',
    'allergies', 'dietary_restrictions', 'continuous_medication', 'medical_report', 'exit_reason',
}
EMAIL = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")


def cell_text(cell):
    value = cell.value
    if value is None:
        return ''
    if isinstance(value, (dt.date, dt.datetime)):
        return value.strftime('%Y-%m-%d')
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def prepare(source, destination):
    repository = Path(__file__).resolve().parents[1]
    destination = destination.resolve()
    if destination.is_relative_to(repository):
        raise ValueError('A pasta de dados pessoais deve ficar fora do repositório.')
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    workbook = openpyxl.load_workbook(source, read_only=True, data_only=True, keep_links=False)
    formulas = openpyxl.load_workbook(source, read_only=True, data_only=False, keep_links=False)
    try:
        sheet = workbook['Base de Dados']
        formula_sheet = formulas['Base de Dados']
        if sheet.max_column != len(KEYS) or sheet.max_row > 30000:
            raise ValueError('A estrutura da planilha mudou; revise o mapeamento antes de importar.')
        labels = [cell_text(c) for c in next(sheet.iter_rows(min_row=1, max_row=1))]
        if not labels[0].startswith('Nome completo') or 'institucional' not in labels[25].lower() or 'pessoal' not in labels[26].lower():
            raise ValueError('As colunas de nome/e-mail não correspondem ao mapeamento esperado.')
        fields = [{
            'key':key, 'label':label, 'kind':'date' if key=='birth_date' else 'textarea' if key in LONG_TEXT else 'text',
            'self_fill':key not in ADMIN_ONLY, 'required':key=='full_name',
        } for key, label in zip(KEYS, labels)]
        rows, invalid_email_cells, cached_formula_cells = [], [], []
        emails_by_row = collections.defaultdict(set)
        for cells, formula_cells in zip(sheet.iter_rows(min_row=2), formula_sheet.iter_rows(min_row=2)):
            values = [cell_text(c) for c in cells]
            if not any(values[i] for i in (0, 1, 25, 26)):
                continue
            if not values[0]:
                raise ValueError(f'Nome completo ausente na linha {cells[0].row}; revisar antes de importar.')
            data = dict(zip(KEYS, values))
            if data['birth_date']:
                parsed = None
                for format_ in ('%Y-%m-%d', '%d/%m/%Y', '%d/%m/%y'):
                    try:
                        parsed = dt.datetime.strptime(data['birth_date'].strip(), format_).date()
                        break
                    except ValueError:
                        pass
                if parsed is None:
                    raise ValueError(f'Data não interpretável em {cells[13].coordinate}; nenhuma data foi inventada.')
                data['birth_date'] = parsed.isoformat()
            for cell, formula_cell in zip(cells, formula_cells):
                if len(cell_text(cell)) > 4000:
                    raise ValueError(f'Campo longo em {cell.coordinate}; não truncar o registro.')
                if formula_cell.data_type == 'f':
                    if cell.value is None:
                        raise ValueError(f'Fórmula sem valor salvo em {cell.coordinate}; recalcular no Excel.')
                    cached_formula_cells.append(cell.coordinate)
            emails = set()
            for index in (25, 26):
                found = [email.lower() for email in EMAIL.findall(values[index])]
                if values[index] and not found:
                    invalid_email_cells.append(cells[index].coordinate)
                emails.update(found)
            for email in emails:
                emails_by_row[email].add(cells[0].row)
            rows.append({'source_key':f'{digest}:base:{cells[0].row}', 'emails':sorted(emails), 'data':data})
        if not rows or len(rows)>500:
            raise ValueError('Lote sem registros ou maior que 500 linhas; revisar o recorte.')
        payload = {'version':1, 'fields':fields, 'rows':rows}
        summary = {
            'source_sha256':digest, 'sheet':'Base de Dados', 'records':len(rows), 'fields':len(fields),
            'self_fill_fields':sum(f['self_fill'] for f in fields),
            'records_with_own_email':sum(bool(r['emails']) for r in rows),
            'records_without_own_email':sum(not r['emails'] for r in rows),
            'distinct_own_emails':len(emails_by_row),
            'shared_email_rows':[sorted(v) for v in emails_by_row.values() if len(v)>1],
            'email_cells_without_valid_address':invalid_email_cells,
            'cached_formula_cells_used':len(cached_formula_cells),
            'embedded_images_not_imported':sum(n.startswith('xl/media/') for n in zipfile.ZipFile(source).namelist()),
            'missing_by_field':{k:sum(not r['data'][k] for r in rows) for k in KEYS},
            'notes':[
                'Dados pessoais somente nesta pasta privada; não versionar.',
                'E-mails de responsáveis não participam do vínculo.',
                'Imagens incorporadas não foram extraídas nem enviadas.',
                'Valores de fórmulas são os salvos pelo Excel; fórmulas não foram executadas.',
            ],
        }
        destination.mkdir(parents=True, exist_ok=True)
        (destination/'team-registry-import.json').write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf-8')
        (destination/'import-summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
        candidates = [{'source_key':r['source_key'], 'emails':r['emails']} for r in rows]
        candidate_literal = json.dumps(candidates, ensure_ascii=False).replace("'", "''")
        sql = f"""-- Read-only match preview. Contains only source keys and the member's own emails.
WITH source AS (
 SELECT value->>'source_key' AS source_key, value->'emails' AS emails
 FROM jsonb_array_elements('{candidate_literal}'::jsonb)
), matches AS (
 SELECT s.source_key,s.emails,array_remove(array_agg(DISTINCT u.id),NULL) AS accounts
 FROM source s LEFT JOIN auth.users u ON u.email_confirmed_at IS NOT NULL
  AND s.emails ? lower(btrim(u.email)) AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=u.id)
 GROUP BY s.source_key,s.emails
), classified AS (
 SELECT m.*,CASE WHEN cardinality(accounts)>1 THEN 'ambiguous'
  WHEN cardinality(accounts)=1 AND EXISTS(
   SELECT 1 FROM source other JOIN auth.users u ON u.id=accounts[1]
   WHERE other.source_key<>m.source_key AND other.emails ? lower(btrim(u.email))) THEN 'ambiguous'
  WHEN cardinality(accounts)=1 THEN 'linked' ELSE 'unlinked' END AS result
 FROM matches m
)
SELECT count(*) AS total_records,
 count(*) FILTER(WHERE result='linked') AS safe_email_matches,
 count(*) FILTER(WHERE result='unlinked') AS unlinked_records,
 count(*) FILTER(WHERE result='ambiguous') AS ambiguous_records,
 count(*) FILTER(WHERE jsonb_array_length(emails)=0) AS records_without_email
FROM classified;
"""
        transport = destination/'transport'
        transport.mkdir(exist_ok=True)
        (transport/'match-preview.sql').write_text(sql, encoding='utf-8')
        print(json.dumps({k:summary[k] for k in (
            'records','fields','self_fill_fields','records_with_own_email','records_without_own_email',
            'distinct_own_emails','shared_email_rows','email_cells_without_valid_address',
            'cached_formula_cells_used','embedded_images_not_imported')},ensure_ascii=False))
    finally:
        workbook.close()
        formulas.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args=parser.parse_args()
    prepare(args.source,args.destination)

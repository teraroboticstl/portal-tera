"""Read-only XLSX extraction. Private output must stay outside the repository."""
import argparse,datetime,decimal,hashlib,json,pathlib,openpyxl

def prepare(source):
 values=openpyxl.load_workbook(source,data_only=True)
 formulas=openpyxl.load_workbook(source,data_only=False)
 sha=hashlib.sha256(source.read_bytes()).hexdigest()
 archive={'filename':source.name,'sheets':[]};entries=[];checks=[]
 def scalar(value):
  return value.isoformat() if isinstance(value,(datetime.date,datetime.datetime,datetime.time)) else value
 def cents(value):
  if value is None:return 0
  amount=decimal.Decimal(str(value))*100
  if amount!=amount.to_integral_value():raise ValueError('Valor com fração de centavo: '+str(value))
  return int(amount)
 years=[int(s.title.split()[-1]) for s in formulas if s.title.startswith('Caixa ')]
 for sheet in formulas:
  cached=values[sheet.title];rows=[]
  for row in sheet:
   cells=[{'cell':c.coordinate,'value':scalar(cached[c.coordinate].value),'raw':scalar(c.value),'formula':c.value if c.data_type=='f' else None,'hyperlink':c.hyperlink.target if c.hyperlink else None,'comment':c.comment.text if c.comment else None} for c in row if c.value is not None or c.hyperlink or c.comment]
   if cells:rows.append({'row':row[0].row,'hidden':bool(sheet.row_dimensions[row[0].row].hidden),'cells':cells})
  archive['sheets'].append({'name':sheet.title,'rows':rows,'merged':[str(r) for r in sheet.merged_cells.ranges]})
  if not sheet.title.startswith('Caixa '):continue
  year=int(sheet.title.split()[-1]);totals=next(r['row'] for r in rows if str(cached.cell(r['row'],2).value).strip().lower()=='totais')
  start=len(entries)
  for n in range(4,totals):
   cells=[cached.cell(n,c).value for c in range(1,11)]
   if not any(v is not None for v in cells):continue
   if not cells[1]:raise ValueError(f'Descrição ausente: {sheet.title}!B{n}')
   date=lambda v:v.date().isoformat() if isinstance(v,datetime.datetime) else v.isoformat() if isinstance(v,datetime.date) else None
   incoming,outgoing,advance=[cents(cells[i]) for i in (8,9,7)]
   entries.append({'source_key':f'{sha}:{sheet.title}:{n}','source_sheet':sheet.title,'source_row':n,'fiscal_year':year,
    'entry_date':date(cells[0]),'payment_date':date(cells[6]),'description':str(cells[1]),'counterparty':str(cells[2] or ''),'nucleus':str(cells[3] or '').strip(),
    'cost_center':str(cells[4] or '').strip(),'status':str(cells[5] or ''),'funding':'historical','kind':'historical',
    'incoming_cents':incoming,'outgoing_cents':outgoing,'advance_cents':advance,'included':not bool(sheet.row_dimensions[n].hidden),
    'track_advance':year==max(years) and advance>0,'notes':'Linha oculta na planilha; preservada e excluída dos totais originais.' if sheet.row_dimensions[n].hidden else ''})
  actual={key:sum(e[key] for e in entries[start:] if e['included']) for key in ['incoming_cents','outgoing_cents','advance_cents']}
  expected={key:cents(cached.cell(totals,col).value) for key,col in [('incoming_cents',9),('outgoing_cents',10),('advance_cents',8)]}
  if actual!=expected:raise ValueError(f'Totais não conciliados em {sheet.title}: {actual} / {expected}')
  checks.append({'year':year,'records':len(entries)-start,'hidden':sum(not e['included'] for e in entries[start:]),'totals':actual})
 catalog={key:[str(r[col].value).strip() for r in formulas['Centros'].iter_rows(min_row=2) if r[col].value is not None] for key,col in [('cost_centers',0),('nuclei',1),('counterparties',2),('statuses',3)]}
 return {'version':1,'source_hash':sha,'filename':source.name,'archive':archive,'catalog':catalog,'checks':checks,'entries':entries}

if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('source',type=pathlib.Path);parser.add_argument('output',type=pathlib.Path);args=parser.parse_args()
 repo=pathlib.Path(__file__).resolve().parent.parent
 if args.output.resolve().is_relative_to(repo):raise SystemExit('Saída financeira deve ficar fora do repositório.')
 payload=prepare(args.source);args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(payload,ensure_ascii=False),encoding='utf8')
 print(json.dumps({'checks':payload['checks'],'records':len(payload['entries']),'bytes':args.output.stat().st_size},ensure_ascii=False))

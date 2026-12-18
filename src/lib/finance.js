export const FUNDING=[['campaign','Campanhas de arrecadação'],['donation','Doação'],['sponsorship','Patrocínio'],['institution','Aporte da instituição'],['team','Caixa do time'],['personal_loan','Recurso particular / empréstimo'],['other','Outra origem'],['historical','Histórico da planilha']];
export const KINDS=[['income','Entrada de dinheiro'],['expense','Compra / despesa paga pelo time'],['advance','Compra com recurso particular a reembolsar'],['loan_cash','Empréstimo recebido em dinheiro'],['in_kind','Doação / patrocínio em material ou serviço'],['opening','Saldo inicial']];
export function canShowFinance(user){return user?.status==='approved' && user?.access_level!=='management_readonly' && (user.access_level==='technician'||(['member','leader'].includes(user.access_level)&&user.email?.trim().toLowerCase()==='teraroboticstl@gmail.com'));}
export const money=cents=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(cents||0)/100);
export const isPayableStatus=value=>['A REEMBOLSAR','REEMBOLSAR','A COMPENSAR','COMPENSAR'].includes(String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase());
export function purchaseDetails(details,key,value){
 const next={...details,[key]:value};
 if(key==='kind'){
  if(['advance','loan_cash'].includes(value))next.funding='personal_loan';
  else if(value==='expense'&&next.funding==='personal_loan')next.funding='team';
 }
 if(key==='funding'&&['expense','advance'].includes(next.kind))next.kind=value==='personal_loan'?'advance':'expense';
 if(key==='kind'||key==='funding'){
  if(next.kind==='expense')next.status='PAGO PELO CAIXA';
  if(['advance','loan_cash'].includes(next.kind))next.status='A REEMBOLSAR';
 }
 return next;
}
export function financialStatus(record,paid=record?.reimbursed_cents||0){
 if(record?.voided)return 'Cancelado';
 if(record?.included===false)return 'Aguardando validação';
 if(record?.advance_cents>0){
  if(!record.track_advance)return 'Dívida histórica para revisão';
  return paid>=record.advance_cents?'Reembolsado':paid>0?'Reembolso parcial':'A reembolsar';
 }
 if(record?.details?.kind==='in_kind')return 'Recebido em bens / serviços';
 return record?.outgoing_cents>0?'Pago pelo caixa':record?.incoming_cents>0?'Recebido':'Sem movimentação de caixa';
}
export function parseMoney(value){
 const text=String(value).trim().replace(/\s/g,'');
 if(!/^\d+(?:,\d{1,2})?$/.test(text))throw Error('Informe um valor positivo, usando vírgula para os centavos e sem separador de milhar.');
 const [units,fraction='']=text.split(',');const amount=Number(units)*100+Number(fraction.padEnd(2,'0'));
 if(!Number.isSafeInteger(amount)||amount<=0||amount>100000000000)throw Error('Valor fora do limite permitido.');
 return amount;
}
export function validateFinanceImport(p){
 if(p?.version!==1||!/^[0-9a-f]{64}$/.test(p.source_hash||'')||!p.archive||!p.catalog||!Array.isArray(p.checks)||!Array.isArray(p.entries)||!p.entries.length||p.entries.length>2000)throw Error('Arquivo de importação financeira inválido.');
 const keys=new Set();
 for(const row of p.entries){
  if(typeof row.source_key!=='string'||!row.source_key.startsWith(p.source_hash+':')||keys.has(row.source_key)||!row.description||row.kind!=='historical'||typeof row.included!=='boolean'||typeof row.track_advance!=='boolean')throw Error('Registro de importação inválido ou repetido.');
  for(const key of ['incoming_cents','outgoing_cents','advance_cents'])if(!Number.isSafeInteger(row[key])||row[key]<0||row[key]>100000000000)throw Error('Valor de importação inválido.');
  keys.add(row.source_key);
 }
 return p;
}

export const FINANCE_MODALITIES=['OBR','FLL','FTC','FRC'];
export function financeNuclei(value){
 const text=String(value||'').trim().toUpperCase();
 if(['TODAS','TODOS'].includes(text))return [...FINANCE_MODALITIES];
 const tokens=text.split(/[^A-Z0-9]+/).filter(Boolean);
 return [...FINANCE_MODALITIES.filter(v=>tokens.includes(v)),...new Set(tokens.filter(v=>!FINANCE_MODALITIES.includes(v)))];
}

export const INCOME_SOURCES=[['sponsorship','Patrocínios'],['campaign','Campanhas de arrecadação'],['sesi','Aportes financeiros do SESI'],['donation','Doações'],['institution','Outros aportes institucionais'],['opening','Saldo transportado de exercícios anteriores'],['loan','Empréstimos recebidos em dinheiro'],['receivable','Recebimentos de restos a receber'],['other','Outras entradas identificadas'],['unclassified','Entradas a classificar']];

export function canReadSharedFinance(user){return user?.status==='approved'&&['member','leader','management_readonly','technician'].includes(user.access_level);}

export function canEditFinance(user){return user?.status==='approved'&&user.access_level==='technician';}

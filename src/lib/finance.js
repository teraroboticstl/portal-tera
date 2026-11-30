export const FUNDING=[['campaign','Campanha beneficente'],['donation','Doação'],['sponsorship','Patrocínio'],['institution','Aporte da instituição'],['team','Caixa do time'],['personal_loan','Recurso particular / empréstimo'],['other','Outra origem'],['historical','Histórico da planilha']];
export const KINDS=[['income','Entrada de dinheiro'],['expense','Compra / despesa paga pelo time'],['advance','Compra com recurso particular a reembolsar'],['loan_cash','Empréstimo recebido em dinheiro'],['in_kind','Doação / patrocínio em material ou serviço'],['opening','Saldo inicial']];
export function canShowFinance(user){return user?.status==='approved' && user?.access_level!=='management_readonly' && (user.access_level==='technician'||user.email?.trim().toLowerCase()==='teraroboticstl@gmail.com');}
export const money=cents=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(cents||0)/100);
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

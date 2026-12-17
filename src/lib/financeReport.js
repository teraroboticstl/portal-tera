import {canShowFinance,money,FUNDING,INCOME_SOURCES,financialStatus} from './finance.js';

export async function loadFinanceReport(call,user,year){
 if(!canShowFinance(user))throw Error('Acesso restrito ao financeiro.');
 year=Number(year);if(!Number.isInteger(year)||year<2000||year>2199)throw Error('Exercício inválido.');
 const currentYear=Number(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Cuiaba',year:'numeric'}).format(new Date()));
 const before=await call(user.id,'years',{year});
 const currentBefore=year===currentYear?before:await call(user.id,'years',{year:currentYear});
 const dashboard=await call(user.id,'dashboard',{year});
 const records=[],ids=new Set();let count;
 do{
  const page=await call(user.id,'list',{year,offset:records.length});
  if(count===undefined)count=Number(page.summary.count);
  if(!Number.isSafeInteger(count)||count<0||count!==Number(page.summary.count))throw Error('Os registros mudaram. Gere o relatório novamente.');
  for(const row of page.items){
   if(Number(row.fiscal_year)!==year||ids.has(row.id))throw Error('Os registros mudaram. Gere o relatório novamente.');
   records.push(row);ids.add(row.id);
  }
  if(records.length<count&&!page.items.length)throw Error('A listagem ficou incompleta. Gere o relatório novamente.');
 }while(records.length<count);
 const after=await call(user.id,'years',{year});
 const currentAfter=year===currentYear?after:await call(user.id,'years',{year:currentYear});
 if(records.length!==count||JSON.stringify(before.snapshot)!==JSON.stringify(after.snapshot)||JSON.stringify(currentBefore.snapshot)!==JSON.stringify(currentAfter.snapshot))throw Error('O financeiro foi atualizado durante a geração. Gere o relatório novamente.');
 await call(user.id,'status');
 return {year,dashboard,years:after,records,generatedAt:new Date().toISOString()};
}

const text=value=>String(value??'').replace(/[\u2010-\u2015]/g,'-').replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/[^\x20-\x7e\xa0-\xff\n]/g,' ').replace(/\s+/g,' ').trim();
const date=value=>value?value.split('-').reverse().join('/'):'Sem data';
const colors={red:[220,38,38],ink:[20,30,45],muted:[86,100,118],line:[219,225,233],green:[5,130,89],blue:[21,112,180],amber:[181,113,0]};
export function renderFinanceReport(jsPDF,report){
 const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4',compress:true});
 const {year,dashboard,records}=report,current=dashboard.current;
 const W=297,H=210,M=12,BOTTOM=194;
 let y=25;
 const font=(size=10,bold=false,color=colors.ink)=>{doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(...color);};
 const write=(value,x,at,size=10,bold=false,color=colors.ink,options={})=>{font(size,bold,color);doc.text(text(value),x,at,options);};
 const paragraph=(value,width=W-2*M,size=9)=>{font(size,false,colors.muted);const lines=doc.splitTextToSize(text(value),width);ensure(lines.length*4.2+3);font(size,false,colors.muted);doc.text(lines,M,y);y+=lines.length*4.2+3;};
 function header(title){doc.setDrawColor(...colors.red);doc.setLineWidth(1);doc.line(M,11,W-M,11);write('TERA ROBOTICS | FINANCEIRO',M,18,9,true,colors.red);write(title,M,26,17,true);y=33;}
 function page(title){doc.addPage();header(title);}
 function ensure(height){if(y+height>BOTTOM)page('Relatório financeiro - exercício '+year+' (continuação)');}
 function heading(value){ensure(18);write(value,M,y,12,true);y+=7;}
 function cards(items){ensure(30);const width=(W-2*M-(items.length-1)*4)/items.length;items.forEach(([label,value,color],index)=>{const x=M+index*(width+4);doc.setFillColor(244,247,251);doc.roundedRect(x,y,width,23,2,2,'F');write(label,x+3,y+6,8,false,colors.muted);write(money(value),x+3,y+16,16,true,color||colors.ink);});y+=30;}
 function bars(items){
  const max=Math.max(1,...items.map(item=>Math.abs(item[1])));
  for(const [label,value,color] of items){ensure(14);write(label,M,y,9);write(money(value),W-M,y,9,true,colors.ink,{align:'right'});y+=3;doc.setFillColor(235,240,245);doc.rect(M,y,W-2*M,3,'F');doc.setFillColor(...(color||colors.blue));if(value)doc.rect(M,y,(W-2*M)*Math.abs(value)/max,3,'F');y+=10;}
 }
 header('Relatório financeiro - exercício '+year);
 paragraph('Emitido em '+new Date(report.generatedAt).toLocaleString('pt-BR',{timeZone:'America/Cuiaba'})+' (Cuiabá). Consulta restrita. '+records.length+' lançamentos do exercício selecionado, sem aplicar os filtros da listagem.');
 heading('Posição atual do time - caixa '+current.year+' | até '+date(current.as_of));
 cards([['Disponível em caixa',current.cash_cents,colors.green],['A reembolsar aos credores',current.outstanding_cents,colors.amber],['Saldo após compensar credores',current.after_reimbursement_cents,colors.blue]]);
 if(Number(current.year)!==Number(year))paragraph('A posição atual acima é do caixa '+current.year+'. Os gráficos anuais e a tabela seguintes correspondem ao exercício '+year+'.');
 heading('Movimentação do caixa atual');
 bars([['Entradas em dinheiro',current.incoming_cents,colors.green],['Compras pagas pelo caixa',current.outgoing_cents,colors.red],['Reembolsos pagos',current.reimbursement_cents,colors.blue]]);
 heading('Entradas por origem - '+current.year);
 for(const [key,label] of INCOME_SOURCES){const value=current.income_sources?.[key];if(['sponsorship','campaign','sesi'].includes(key)||value?.amount_cents){ensure(7);write(label,M,y,9);write(money(value?.amount_cents||0),W-M,y,9,true,colors.ink,{align:'right'});y+=6;}}
 paragraph('Bens e serviços recebidos sem dinheiro não compõem o caixa. Saldo transportado e empréstimos não são nova arrecadação.');
 page('Compromissos e exercício selecionado - '+year);
 heading('Saldo atual a reembolsar por credor');
 const creditors=dashboard.creditors||[];
 if(!creditors.length)paragraph('Nenhuma dívida ativa a reembolsar.');
 for(let start=0;start<creditors.length;start+=8){if(start)page('Credores - continuação');bars(creditors.slice(start,start+8).map(c=>[c.name,c.outstanding_cents,colors.amber]));}
 if(y>135)page('Posição do exercício selecionado - '+year);
 heading('Posição do exercício '+year);
 const period=report.years.periods.find(p=>Number(p.fiscal_year)===year),snapshot=period?.snapshot||report.years.snapshot;
 cards([['Saldo inicial transportado',snapshot.opening_cents],['Saldo do exercício',snapshot.cash_cents],['Restos a pagar',snapshot.payable_cents,colors.amber],['Restos a receber',snapshot.receivable_cents,colors.blue]]);
 paragraph(period?'Exercício fechado: posição preservada no encerramento. A tabela apresenta os lançamentos e classificações disponíveis na emissão.':'Exercício aberto: posição dos registros do exercício. Gráficos mensais consideram movimentações até '+date(current.as_of)+'.');
 page('Evolução mensal - '+year);
 paragraph('Entradas, compras pagas pelo caixa, reembolsos e compras particulares. Reembolsos retiram caixa somente na data do pagamento.');
 const months=dashboard.months.filter(m=>!m.future),plotTop=y+8,plotBottom=115,plotH=plotBottom-plotTop,left=25,right=280;
 const scale=Math.max(1,...months.flatMap(m=>[m.incoming_cents,m.outgoing_cents+m.reimbursement_cents,m.advance_cents]));
 for(let tick=0;tick<=4;tick++){const at=plotBottom-plotH*tick/4;doc.setDrawColor(...colors.line);doc.setLineWidth(.2);doc.line(left,at,right,at);write(money(scale*tick/4),M,at,6,false,colors.muted);}
 const group=(right-left)/Math.max(1,months.length),barW=Math.min(4,group/5),monthNames=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
 months.forEach((m,index)=>{const x=left+index*group+group/2;[[m.incoming_cents,colors.green,-1.5],[m.outgoing_cents+m.reimbursement_cents,colors.red,-.4],[m.advance_cents,colors.amber,.7]].forEach(([value,color,offset])=>{doc.setFillColor(...color);const h=value/scale*plotH;if(h)doc.rect(x+offset*barW,plotBottom-h,barW,h,'F');});write(monthNames[m.month-1],x,plotBottom+5,7,false,colors.muted,{align:'center'});});
 y=126;write('Verde: entradas | Vermelho: saídas e reembolsos | Amarelo: compras / empréstimos particulares',M,y,8);y+=8;
 const columns=[18,45,45,45,45,45],labels=['Mês','Entradas','Saídas do caixa','Reembolsos','Resultado','Particulares'];
 font(8,true);let x=M;labels.forEach((label,i)=>{doc.text(label,x,y);x+=columns[i];});y+=6;
 months.forEach(m=>{x=M;[monthNames[m.month-1],money(m.incoming_cents),money(m.outgoing_cents),money(m.reimbursement_cents),money(m.net_cents),money(m.advance_cents)].forEach((value,i)=>{write(value,x,y,8);x+=columns[i];});y+=4.2;});
 if(dashboard.undated.count){y+=3;paragraph(dashboard.undated.count+' registros estão sem data: compõem os totais anuais, mas não são atribuídos a um mês.');}
 page('Custos por modalidade - '+year);
 paragraph('Custos compartilhados são divididos igualmente entre as modalidades. Compras particulares entram uma vez, independentemente do reembolso. Empréstimos em dinheiro, saldos anteriores, bens recebidos, registros futuros, pendentes e cancelados são excluídos deste gráfico.');
 bars((dashboard.modality_costs||[]).map(item=>[item.name,item.total_cents,colors.blue]));
 write('Total dos custos: '+money((dashboard.modality_costs||[]).reduce((sum,item)=>sum+item.total_cents,0)),M,y,11,true);y+=10;
 paragraph('A tabela a seguir inclui TODOS os lançamentos do exercício '+year+', inclusive pendentes, cancelados, sem data e futuros. Seus estados ficam identificados. Saída inclui compras e reembolsos vinculados ao lançamento; pagamentos podem ocorrer em outro exercício e não devem ser somados como fluxo de caixa deste ano.');
 const widths=[18,57,20,31,28,25,25,22,22,25],heads=['Data','Descrição','Modalidade','Centro de custo','Credor / origem','Recurso','Situação','Entrada','Saída*','A reembolsar'];
 function tableHeader(){doc.setFillColor(...colors.ink);doc.rect(M,y,W-2*M,9,'F');let x=M;heads.forEach((h,i)=>{write(h,x+1,y+5.5,7,true,[255,255,255]);x+=widths[i];});y+=9;}
 function tablePage(){page('Lançamentos do exercício '+year);write(records.length+' registros | valores em R$ | * consulte a nota sobre datas dos reembolsos',M,y,8,false,colors.muted);y+=7;tableHeader();}
 tablePage();
 const funding=Object.fromEntries(FUNDING);
 const sorted=[...records].sort((a,b)=>(a.entry_date||'9999').localeCompare(b.entry_date||'9999')||String(a.id).localeCompare(String(b.id)));
 sorted.forEach((row,index)=>{
  const debt=row.track_advance?Math.max(0,row.advance_cents-(row.reimbursed_cents||0)):0;
  const status=(row.financial_status||financialStatus(row))+(row.entry_date>current.as_of?' / futuro':'');
  const cells=[date(row.entry_date),row.details.description,row.details.nucleus||'Não informado',row.details.cost_center||'Não informado',row.details.counterparty||'Não informado',(funding[row.details.funding]||row.details.funding||'Não informada')+(row.details.funding==='institution'?' / '+(row.details.institution_name||'Não identificada'):''),status,money(row.incoming_cents),money(row.outgoing_cents+(row.reimbursed_cents||0)),money(debt)];
  font(7);const lines=cells.map((value,i)=>doc.splitTextToSize(text(value),widths[i]-2));let remaining=Math.max(...lines.map(v=>v.length)),lineOffset=0;
  while(remaining>0){
   if(y+11>BOTTOM)tablePage();
   const capacity=Math.max(1,Math.floor((BOTTOM-y-4)/3.3)),take=Math.min(remaining,capacity),height=Math.max(11,take*3.3+4);
   if(index%2===0){doc.setFillColor(245,247,250);doc.rect(M,y,W-2*M,height,'F');}
   let x=M;font(7);lines.forEach((parts,i)=>{const segment=parts.slice(lineOffset,lineOffset+take);if(segment.length)doc.text(segment,x+1,y+4);x+=widths[i];});
   doc.setDrawColor(...colors.line);doc.setLineWidth(.15);doc.line(M,y+height,W-M,y+height);y+=height;remaining-=take;lineOffset+=take;
   if(remaining)tablePage();
  }
 });
 if(!records.length)paragraph('Nenhum lançamento neste exercício.');
 const pages=doc.getNumberOfPages();for(let number=1;number<=pages;number++){doc.setPage(number);doc.setDrawColor(...colors.line);doc.line(M,H-10,W-M,H-10);write('Portal Tera | Consulta financeira restrita | Exercício '+year,M,H-6,7,false,colors.muted);write(number+' / '+pages,W-M,H-6,7,false,colors.muted,{align:'right'});}
 doc.setProperties({title:'Financeiro Tera - exercício '+year,subject:'Resumo, gráficos e lançamentos financeiros',author:'Tera Robotics'});
 return doc;
}

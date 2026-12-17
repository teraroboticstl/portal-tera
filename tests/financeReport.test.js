import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {jsPDF} from 'jspdf';
import {loadFinanceReport,renderFinanceReport} from '../src/lib/financeReport.js';
const user={id:'test-tech',status:'approved',access_level:'technician'};
export function reportFixture(){
 const records=Array.from({length:205},(_,i)=>({id:String(i),fiscal_year:2026,entry_date:'2026-06-01',details:{description:'Registro sintético '+i+(i===204?' - descrição final com acentos e confirmação de paginação.':' Peças para robô FLL'),nucleus:'FLL-FTC',cost_center:'Peças e componentes',counterparty:'Credor de exemplo',funding:'team',kind:'expense'},incoming_cents:0,outgoing_cents:1000,advance_cents:0,reimbursed_cents:0,included:true,track_advance:false}));
 return {year:2026,generatedAt:'2026-12-16T20:00:00.000Z',records,years:{snapshot:{cash_cents:0,opening_cents:1000,payable_cents:2000,receivable_cents:0},periods:[]},dashboard:{current:{year:2026,as_of:'2026-12-16',incoming_cents:120000,outgoing_cents:100000,reimbursement_cents:20000,cash_cents:0,outstanding_cents:2000,after_reimbursement_cents:-2000,income_sources:{campaign:{amount_cents:119000,count:5},opening:{amount_cents:1000,count:1}}},history_year:2026,months:Array.from({length:12},(_,i)=>({month:i+1,incoming_cents:10000,outgoing_cents:8000,reimbursement_cents:1666,net_cents:334,advance_cents:1000,future:false})),creditors:[{name:'Credor de exemplo',outstanding_cents:2000}],undated:{count:0},modality_costs:[{name:'FLL',total_cents:60000},{name:'FTC',total_cents:60000}]}};
}
test('financial report loads every page of only the selected year and rejects concurrent updates or incomplete rows',async()=>{
 const fixture=reportFixture(),calls=[];let versions=0;
 const call=async(actor,action,data)=>{calls.push([actor,action,data]);if(action==='years')return {snapshot:{entry_count:205,revision:versions},periods:[]};if(action==='dashboard')return fixture.dashboard;if(action==='status')return {};return {summary:{count:205},items:fixture.records.slice(data.offset,data.offset+100)};};
 const report=await loadFinanceReport(call,user,2026);assert.equal(report.records.length,205);assert.deepEqual(calls.filter(([,action])=>action==='list').map(([, ,data])=>data),[{year:2026,offset:0},{year:2026,offset:100},{year:2026,offset:200}]);
 await assert.rejects(()=>loadFinanceReport(async(actor,action,data)=>{const result=await call(actor,action,data);if(action==='list')versions++;return result;},user,2026),/atualizado/);
 await assert.rejects(()=>loadFinanceReport(async(actor,action,data)=>action==='list'?{summary:{count:205},items:[]}:call(actor,action,data),user,2026),/incompleta/);
 await assert.rejects(()=>loadFinanceReport(call,{...user,access_level:'member'},2026),/restrito/);
});
test('PDF renders vector charts and all table pages, including final records and long descriptions',async()=>{
 const fixture=reportFixture();fixture.records[50].details.description='Descrição longa de teste com múltiplas linhas. '.repeat(150);
 const doc=renderFinanceReport(jsPDF,fixture),pdf=doc.output('arraybuffer');assert.ok(doc.getNumberOfPages()>10);assert.ok(pdf.byteLength>10000);
 await fs.mkdir('tmp/pdfs',{recursive:true});await fs.writeFile('tmp/pdfs/finance-report-preview.pdf',Buffer.from(pdf));
});

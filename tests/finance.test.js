import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';
import {canShowFinance,parseMoney,validateFinanceImport} from '../src/lib/finance.js';
import {createFinanceClient} from '../src/api/financeClient.js';
import {authorizeFinanceFiles,validateFinanceFile,assertPrivateFinanceFolder} from '../api/_lib/financeFiles.js';

test('Finance UI access is limited to approved technicians and the one named administrator',()=>{
 assert.equal(canShowFinance({status:'approved',access_level:'technician'}),true);
 assert.equal(canShowFinance({status:'approved',access_level:'leader',email:'teraroboticstl@gmail.com'}),true);
 for(const access_level of ['leader','member','trainee','student','public','management_readonly'])assert.equal(canShowFinance({status:'approved',access_level,email:'other@example.test'}),false);
 assert.equal(canShowFinance({status:'pending',access_level:'technician'}),false);
 assert.equal(canShowFinance({status:'approved',access_level:'management_readonly',email:'teraroboticstl@gmail.com'}),false);
 assert.equal(parseMoney('1,05'),105);assert.equal(parseMoney('450'),45000);
 for(const value of ['-1','1.000,50','1,999','0','NaN',''])assert.throws(()=>parseMoney(value));
});

test('financial RPC verifies both session boundaries and protected attachments fail closed',async()=>{
 const user={id:'actor'};let changed=false;
 const client={auth:{getUser:async()=>({data:{user:changed?{id:'other'}:user}})},rpc:async()=>{changed=true;return {data:{actor:'actor',action:'list',allowed:true}};}};
 await assert.rejects(()=>createFinanceClient(client)('actor','list'),/Não foi possível/);
 const packet={actor:'actor',action:'status',allowed:true};
 await authorizeFinanceFiles({rpc:async()=>({data:packet})},'actor');
 for(const data of [{...packet,allowed:false},{...packet,actor:'other'},null])await assert.rejects(()=>authorizeFinanceFiles({rpc:async()=>({data})},'actor'));
 validateFinanceFile({mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7')});
 assert.throws(()=>validateFinanceFile({mimeType:'application/pdf',buffer:Buffer.from('<html>')}));
 assert.throws(()=>validateFinanceFile({mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')}));
 await assertPrivateFinanceFolder({permissions:{list:async()=>({data:{permissions:[{type:'user',role:'owner'}]}})}},'private-folder');
 for(const permissions of [[],[{type:'anyone',role:'reader'}],[{type:'user',role:'owner'},{type:'user',role:'reader'}],[{type:'domain',role:'reader'}]])
  await assert.rejects(()=>assertPrivateFinanceFolder({permissions:{list:async()=>({data:{permissions}})}},'shared-folder'));
});

test('private financial database: import, validation, cash, loans, repayments, audit and authorization',async t=>{
 const {db,call,id,scalar}=await financeDatabase();const hash='a'.repeat(64);
 const row=(n,extra={})=>({source_key:hash+':synthetic:'+n,source_sheet:'Synthetic',source_row:n,fiscal_year:2026,entry_date:'2026-11-01',payment_date:null,description:'Synthetic '+n,counterparty:'Synthetic technician',nucleus:'FRC',cost_center:'Parts',kind:'historical',funding:'historical',status:'A PAGAR',incoming_cents:0,outgoing_cents:0,advance_cents:0,included:true,track_advance:false,...extra});
 const payload={version:1,source_hash:hash,filename:'synthetic.xlsx',archive:{sheets:[{name:'Original',raw:'PRESERVED'}]},catalog:{nuclei:['FRC']},checks:[],entries:[row(1,{incoming_cents:20000}),row(2,{outgoing_cents:1000}),row(3,{advance_cents:5000,track_advance:true}),row(4,{outgoing_cents:300,included:false}),row(5,{fiscal_year:2025,advance_cents:9000})]};
 const detail=kind=>({description:'Synthetic '+kind,counterparty:'Synthetic creditor',nucleus:'FTC',cost_center:'Tools',status:'PAGO',funding:kind==='advance'?'personal_loan':'donation',kind});
 async function create(kind,amount=1000,extra={}){return (await call(2,'save',{request_id:crypto.randomUUID(),entry_date:'2026-11-10',details:detail(kind),amount_cents:amount,...extra})).id;}
 try{
  await t.test('denies other leaders, seed admins, students, management, pending or unverified technicians',async()=>{
   for(const n of [1,2])assert.equal((await call(n,'status')).allowed,true);
   for(const n of [3,4,5,6,7,8,9,10])for(const action of ['status','list','read','save','import','attach'])await assert.rejects(()=>call(n,action,{id:id(1)}),e=>e.code==='42501');
   await db.exec('SET ROLE anon');try{await assert.rejects(()=>db.query("SELECT portal_finance('list')"),/permission denied/);}finally{await db.exec('RESET ROLE');}
  });
  await t.test('imports every historical row once; archive remains exact and hidden rows await validation',async()=>{
   validateFinanceImport(payload);assert.equal((await call(2,'import',payload)).imported,5);
   assert.equal((await call(1,'import',payload)).imported,0);
   const p=await call(2,'list',{year:'2026'});assert.equal(p.summary.count,4);assert.equal(p.summary.pending,1);
   assert.equal(p.summary.incoming_cents,20000);assert.equal(p.summary.outgoing_cents,1000);assert.equal(p.summary.outstanding_cents,5000);
   assert.equal((await call(1,'list',{year:'2025'})).summary.outstanding_cents,0,'prior-year loan positions are not duplicated as current debts');
   assert.deepEqual((await call(2,'archive',{source_hash:hash})).import.archive,payload.archive);
   const pending=p.items.find(e=>!e.included);await call(2,'validate',{id:pending.id,revision:pending.revision});
   await assert.rejects(()=>call(1,'validate',{id:pending.id,revision:pending.revision}),/FINANCE_STALE/);
   assert.equal((await call(2,'list',{year:'2026'})).summary.outgoing_cents,1300);
  });
  await t.test('private purchases create debt without spending team cash; in-kind gifts do not invent cash',async()=>{
   const advance=await create('advance',12000);const a=(await call(2,'read',{id:advance})).entry;
   assert.equal(a.advance_cents,12000);assert.equal(a.outgoing_cents,0);assert.equal(a.incoming_cents,0);assert.equal(a.track_advance,true);
   const gift=(await call(2,'read',{id:await create('in_kind',4000)})).entry;
   assert.equal(gift.details.in_kind_cents,4000);assert.equal(gift.incoming_cents+gift.outgoing_cents+gift.advance_cents,0);
   const loan=(await call(2,'read',{id:await create('loan_cash',1500)})).entry;assert.equal(loan.incoming_cents,1500);assert.equal(loan.advance_cents,1500);
   const req=crypto.randomUUID(),p={request_id:req,entry_date:'2026-11-10',details:detail('income'),amount_cents:2500};
   assert.equal((await call(2,'save',p)).id,(await call(2,'save',p)).id);
  });
  await t.test('partial reimbursements are capped, revision checked, cash-dated and auditable',async()=>{
   const loan=await create('advance',10000);let rec=(await call(2,'read',{id:loan})).entry;
   await call(2,'reimburse',{id:loan,revision:rec.revision,request_id:crypto.randomUUID(),amount_cents:2500,payment_date:'2026-11-20',notes:'Partial'});
   rec=(await call(2,'read',{id:loan})).entry;
   await assert.rejects(()=>call(2,'reimburse',{id:loan,revision:rec.revision,request_id:crypto.randomUUID(),amount_cents:7501,payment_date:'2026-11-20'}),/EXCESS_REIMBURSEMENT/);
   await call(2,'reimburse',{id:loan,revision:rec.revision,request_id:crypto.randomUUID(),amount_cents:7500,payment_date:'2027-01-02'});
   assert.equal((await call(2,'list',{year:'2026',search:'Synthetic advance'})).summary.reimbursement_cash_cents,2500);
   assert.equal((await call(2,'list',{year:'2027'})).summary.reimbursement_cash_cents,7500);
   const packet=await call(2,'read',{id:loan});assert.equal(packet.reimbursements.length,2);assert.ok(packet.audit.some(a=>a.action==='reimburse'));
   await assert.rejects(()=>call(2,'void',{id:loan,revision:packet.entry.revision,reason:'Wrong'}),/CANCELLATION_INVALID/);
  });
  await t.test('cancellations retain evidence, edits retain amounts and direct tables/helpers remain private',async()=>{
   const entry=await create('expense',333);let packet=await call(2,'read',{id:entry});
   await call(2,'attach',{entry_id:entry,file_id:'synthetic_receipt_123',filename:'receipt.pdf',mime_type:'application/pdf',size_bytes:100,purpose:'receipt'});
   await call(2,'save',{id:entry,revision:packet.entry.revision,details:{...packet.entry.details,description:'Corrected description'},track_advance:false,outgoing_cents:999999});
   packet=await call(2,'read',{id:entry});assert.equal(packet.entry.outgoing_cents,333);
   await call(2,'void',{id:entry,revision:packet.entry.revision,reason:'Duplicate entry'});
   packet=await call(2,'read',{id:entry});assert.equal(packet.entry.voided,true);assert.equal(packet.attachments.length,1);
   assert.equal((await call(2,'list',{year:'2026',search:'Corrected description'})).summary.outgoing_cents,0);
   await db.exec('SET ROLE authenticated');try{
    for(const table of ['finance_entries','finance_imports','finance_reimbursements','finance_attachments','finance_audit'])await assert.rejects(()=>db.query('SELECT * FROM '+table),/permission denied/);
    await assert.rejects(()=>db.query('SELECT portal_finance_allowed()'),/permission denied/);
    await assert.rejects(()=>db.query("SELECT finance_details('{}')"),/permission denied/);
   }finally{await db.exec('RESET ROLE');}
   assert.equal(await scalar("SELECT count(*)::integer FROM pg_class WHERE relname IN ('finance_entries','finance_imports','finance_reimbursements','finance_attachments','finance_audit') AND relrowsecurity"),5);
  });
 }finally{await db.close();}
});

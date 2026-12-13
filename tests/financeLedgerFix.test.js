import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';
import {purchaseDetails,financialStatus} from '../src/lib/finance.js';

test('purchase origin and payment classification stay synchronized in the editor',()=>{
 const expense={kind:'expense',funding:'team',status:'PAGO'};
 assert.deepEqual(purchaseDetails(expense,'funding','personal_loan'),{kind:'advance',funding:'personal_loan',status:'A REEMBOLSAR'});
 assert.equal(purchaseDetails({kind:'advance',funding:'personal_loan'},'funding','institution').kind,'expense');
 assert.equal(purchaseDetails(expense,'kind','advance').funding,'personal_loan');
 for(const kind of ['expense','advance','loan_cash']){
  const imported={kind,funding:'personal_loan',status:'REEMBOLSADO'};
  assert.equal(purchaseDetails(imported,'status','À REEMBOLSAR').status,'À REEMBOLSAR');
  assert.equal(purchaseDetails(imported,'description','Updated description').status,'REEMBOLSADO');
  assert.equal(purchaseDetails(imported,'status','').status,'');
 }
 assert.equal(financialStatus({included:true,advance_cents:10000,track_advance:true},3000),'Reembolso parcial');
 assert.equal(financialStatus({included:true,advance_cents:10000,track_advance:true},10000),'Reembolsado');
});

test('ledger correction preserves evidence, synchronizes manual purchases and computes complete private dashboards',async t=>{
 const {db,call,scalar}=await financeDatabase();
 const details=(kind='expense',funding='team')=>({kind,funding,description:'Synthetic purchase',counterparty:'Synthetic creditor',nucleus:'FRC',cost_center:'Parts',status:'À PAGAR'});
 async function create(kind='expense',funding='team',amount=1525,date='2026-12-01'){
  return (await call(2,'save',{request_id:crypto.randomUUID(),entry_date:date,details:details(kind,funding),amount_cents:amount})).id;
 }
 const bug=await create('expense','personal_loan');
 await call(2,'attach',{entry_id:bug,file_id:'synthetic_evidence_123',filename:'receipt.pdf',mime_type:'application/pdf',size_bytes:30,purpose:'receipt'});
 const legitimate=await create('expense','team',2500);
 const hash='c'.repeat(64);
 await db.query("INSERT INTO finance_imports VALUES($1,'synthetic.xlsx','{}','{}','[]',$2,now())",[hash,'40000000-0000-4000-8000-000000000001']);
 await db.query("INSERT INTO finance_entries(source_hash,source_key,fiscal_year,details,outgoing_cents,created_by,updated_by) VALUES($1,'original',2026,$2,2000,$3,$3)",[hash,JSON.stringify(details('historical','historical')),'40000000-0000-4000-8000-000000000001']);
 try{
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261212_finance_classification_and_dashboard.sql',import.meta.url),'utf8'));
  await t.test('repairs only unambiguous personal cash expenses and retains original rows, amounts, attachments and audit',async()=>{
   const packet=await call(2,'read',{id:bug});assert.equal(packet.entry.outgoing_cents,0);assert.equal(packet.entry.advance_cents,1525);assert.equal(packet.entry.track_advance,true);
   assert.equal(packet.entry.financial_status,'A reembolsar');assert.equal(packet.attachments.length,1);assert.equal(packet.entry.revision,2);
   assert.equal((await call(2,'read',{id:legitimate})).entry.outgoing_cents,2500);
   assert.equal(await scalar("SELECT outgoing_cents FROM finance_entries WHERE source_key='original'"),2000);
   assert.equal(await scalar("SELECT count(*)::integer FROM finance_audit WHERE action='repair_personal_purchase'"),1);
  });
  await t.test('create and edit move personal purchases to debt, never by a free-text status; classification is reversible without deleting',async()=>{
   const id=await create('expense','personal_loan',8000);let row=(await call(2,'read',{id})).entry;
   assert.equal(row.details.kind,'advance');assert.equal(row.advance_cents,8000);assert.equal(row.outgoing_cents,0);
   const cash=await create('expense','team',2000);let rec=(await call(2,'read',{id:cash})).entry;
   assert.equal(rec.details.status,'PAGO PELO CAIXA','a payable text does not invent a private loan');
   await call(2,'save',{id:cash,revision:rec.revision,details:details('expense','personal_loan'),track_advance:false});
   rec=(await call(2,'read',{id:cash})).entry;assert.equal(rec.advance_cents,2000);assert.equal(rec.outgoing_cents,0);
   await call(2,'save',{id:cash,revision:rec.revision,details:details('expense','team'),track_advance:false});
   rec=(await call(2,'read',{id:cash})).entry;assert.equal(rec.outgoing_cents,2000);assert.equal(rec.advance_cents,0);
   await call(2,'reimburse',{id,revision:row.revision,request_id:crypto.randomUUID(),payment_date:'2026-12-05',amount_cents:3000});
   row=(await call(2,'read',{id})).entry;assert.equal(row.financial_status,'Reembolso parcial');assert.equal(row.details.status,'REEMBOLSO PARCIAL');
   await assert.rejects(()=>call(2,'save',{id,revision:row.revision,details:details('expense','team'),track_advance:false}),/HAS_REIMBURSEMENTS/);
   await assert.rejects(()=>call(2,'reimburse',{id,revision:row.revision,request_id:crypto.randomUUID(),payment_date:'2026-12-06',amount_cents:5001}),/EXCESS_REIMBURSEMENT/);
   await call(2,'reimburse',{id,revision:row.revision,request_id:crypto.randomUUID(),payment_date:'2026-12-06',amount_cents:5000});
   assert.equal((await call(2,'read',{id})).entry.financial_status,'Reembolsado');
  });
  await t.test('dashboard excludes pending/cancelled/future/in-kind cash, isolates years and payments, and includes every page',async()=>{
   const who='40000000-0000-4000-8000-000000000002';
   await db.query("INSERT INTO finance_entries(fiscal_year,entry_date,details,incoming_cents,created_by,updated_by) SELECT 2026,'2026-11-01',$1,100,$2,$2 FROM generate_series(1,111)",[JSON.stringify(details('income','campaign')),who]);
   await db.query("INSERT INTO finance_entries(fiscal_year,details,incoming_cents,created_by,updated_by) VALUES(2026,$1,900,$2,$2)",[JSON.stringify(details('opening','team')),who]);
   const gift={...details('historical','historical'),status:'EM PEÇAS'};
   await db.query("INSERT INTO finance_entries(fiscal_year,entry_date,details,incoming_cents,outgoing_cents,created_by,updated_by) VALUES(2026,'2026-11-01',$1,50000,50000,$2,$2)",[JSON.stringify(gift),who]);
   await db.query("INSERT INTO finance_entries(fiscal_year,entry_date,details,incoming_cents,included,created_by,updated_by) VALUES(2026,'2026-11-01',$1,60000,false,$2,$2),(2026,'2026-12-31',$1,100000,true,$2,$2),(2025,'2025-01-01',$1,1000000,true,$2,$2)",[JSON.stringify(details('income','campaign')),who]);
   const packet=await call(2,'dashboard',{year:'2026',as_of:'2026-12-12'});
   assert.equal(packet.current.incoming_cents,12000);assert.equal(packet.current.outgoing_cents,6500);
   assert.equal(packet.current.reimbursement_cents,8000);assert.equal(packet.current.cash_cents,-2500);
   assert.equal(packet.current.outstanding_cents,1525);assert.equal(packet.current.after_reimbursement_cents,-4025);
   assert.equal(packet.current.pending_count,1);assert.equal(packet.creditors[0].outstanding_cents,1525);
   assert.equal(packet.reviews.length,1);assert.equal(packet.reviews[0].source_key,'original');
   assert.equal(packet.months.find(m=>m.month===11).incoming_cents,11100);assert.equal(packet.months.find(m=>m.month===12).reimbursement_cents,8000);
   assert.equal(packet.undated.incoming_cents,900);assert.equal(packet.undated.outgoing_cents,2000);
   const listing=await call(2,'list',{year:'2026'});assert.equal(listing.items.length,100);assert.equal(listing.summary.cash_incoming_cents,112000);
   assert.equal(listing.summary.cash_outgoing_cents,6500);
  });
  await t.test('no new financial access is granted by the dashboard or renamed helpers',async()=>{
   for(const n of [3,4,5,6,7,8,9,10])await assert.rejects(()=>call(n,'dashboard'),e=>e.code==='42501');
   await db.exec('SET ROLE authenticated');try{
    await assert.rejects(()=>db.query("SELECT portal_finance_before_ledger_fix('list','{}')"),/permission denied/);
    await assert.rejects(()=>db.query("SELECT * FROM finance_selected('{}')"),/permission denied/);
    await assert.rejects(()=>db.query('SELECT * FROM finance_entries'),/permission denied/);
   }finally{await db.exec('RESET ROLE');}
  });
 }finally{await db.close();}
});

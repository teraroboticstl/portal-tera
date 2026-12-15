import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';

test('partial and total payment reversals preserve originals, cash dates, audit, idempotency and access guards',async()=>{
 const {db,call,id,scalar}=await financeDatabase();
 try{
  for(const name of ['classification_and_dashboard','import_reclassification','total_reimbursements','year_closing','z_creditor_filter','zz_payable_status','zzz_reopen_reimbursements','zzzz_edit_amounts'])await db.exec(await fs.readFile(new URL('../supabase/migrations/20261212_finance_'+name+'.sql',import.meta.url),'utf8'));
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261215_finance_reverse_reimbursement.sql',import.meta.url),'utf8'));
  const entryId=(await call(2,'save',{request_id:crypto.randomUUID(),entry_date:'2026-06-01',amount_cents:10000,details:{kind:'advance',funding:'personal_loan',description:'Synthetic repayment reversal',counterparty:'Synthetic creditor'}})).id;
  let e=(await call(2,'read',{id:entryId})).entry;
  for(const [date,amount] of [['2026-11-10',3000],['2026-12-10',4000]]){await call(2,'reimburse',{id:entryId,revision:e.revision,request_id:crypto.randomUUID(),payment_date:date,amount_cents:amount});e=(await call(2,'read',{id:entryId})).entry;}
  const change={id:entryId,revision:e.revision,request_id:crypto.randomUUID(),paid_cents:7000,amount_cents:4500,reason:'Synthetic correction',confirmed:true};
  for(const n of [3,4,5,6,7,8,10])await assert.rejects(()=>call(n,'reverse_reimbursement',change),/ACCESS_DENIED/);
  await assert.rejects(()=>call(2,'reverse_reimbursement',{...change,confirmed:false}),/REVERSAL_INVALID/);
  await assert.rejects(()=>call(2,'reverse_reimbursement',{...change,amount_cents:7001}),/EXCESS_REVERSAL/);
  await assert.rejects(()=>call(2,'reverse_reimbursement',{...change,paid_cents:6999}),/REVERSAL_CHANGED/);
  await assert.rejects(()=>call(2,'reverse_reimbursement',{...change,reason:''}),/REVERSAL_INVALID/);
  const result=await call(2,'reverse_reimbursement',change);assert.equal(result.reversed_cents,4500);assert.equal(result.paid_cents,2500);
  const read=await call(2,'read',{id:entryId});e=read.entry;
  assert.equal(e.financial_status,'Reembolso parcial');assert.equal(read.reimbursements.length,1);assert.equal(read.reimbursements[0].amount_cents,2500);assert.equal(read.reimbursements[0].payment_date,'2026-11-10');
  assert.equal(read.reimbursement_reversals.length,2);assert.deepEqual(read.reimbursement_reversals.map(r=>r.reversed_cents).sort((a,b)=>a-b),[500,4000]);
  assert.equal(await scalar('SELECT count(*)::integer FROM finance_reimbursements WHERE entry_id=$1',[entryId]),3,'original payments retained plus one active remainder');
  let dash=await call(2,'dashboard',{year:2026,as_of:'2026-12-15'});assert.equal(dash.current.reimbursement_cents,2500);assert.equal(dash.current.cash_cents,-2500);assert.equal(dash.current.outstanding_cents,7500);assert.equal(dash.months[10].reimbursement_cents,2500);assert.equal(dash.months[11].reimbursement_cents,0);
  assert.equal((await call(2,'list',{year:2026})).summary.reimbursement_cash_cents,2500);assert.equal((await call(2,'years',{year:2026})).snapshot.payable_cents,7500);
  assert.equal((await call(2,'reverse_reimbursement',change)).already_recorded,true);
  assert.equal(await scalar('SELECT count(*)::integer FROM finance_reimbursement_reversals'),1);
  await assert.rejects(()=>call(2,'reverse_reimbursement',{...change,amount_cents:4000}),/REVERSAL_CHANGED/);
  await assert.rejects(()=>call(2,'reverse_reimbursement',{...change,request_id:crypto.randomUUID()}),/STALE/);
  const total={...change,revision:e.revision,request_id:crypto.randomUUID(),paid_cents:2500,amount_cents:2500};await call(1,'reverse_reimbursement',total);
  e=(await call(2,'read',{id:entryId})).entry;assert.equal(e.financial_status,'A reembolsar');dash=await call(2,'dashboard');assert.equal(dash.current.reimbursement_cents,0);assert.equal(dash.current.outstanding_cents,10000);
  // Reimbursement can be recorded again after a full reversal, without duplicates.
  await call(2,'reimburse_total',{items:[{id:entryId,revision:e.revision,request_id:crypto.randomUUID(),balance_cents:10000}],total_cents:10000,payment_date:'2026-12-15'});
  e=(await call(2,'read',{id:entryId})).entry;
  await db.query("INSERT INTO finance_periods VALUES(2026,now(),$1,'{}','Synthetic closed year',null)",[id(2)]);
  await assert.rejects(()=>call(2,'reverse_reimbursement',{...total,request_id:crypto.randomUUID(),revision:e.revision,paid_cents:10000,amount_cents:10000}),/YEAR_CLOSED/);
  assert.equal((await call(2,'read',{id:entryId})).reimbursements.length,1);
  await assert.rejects(()=>db.exec('SET ROLE authenticated; SELECT * FROM finance_reimbursement_reversals'),/permission denied/);
 }finally{await db.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';
import {isPayableStatus} from '../src/lib/finance.js';

test('confirmed reopening reverses payments without deleting history and updates every financial balance',async()=>{
 const {db,call,id,scalar}=await financeDatabase();
 try{
  for(const name of ['classification_and_dashboard','import_reclassification','total_reimbursements','year_closing','z_creditor_filter','zz_payable_status','zzz_reopen_reimbursements'])await db.exec(await fs.readFile(new URL('../supabase/migrations/20261212_finance_'+name+'.sql',import.meta.url),'utf8'));
  const details={kind:'advance',funding:'personal_loan',description:'Synthetic paid purchase',counterparty:'Synthetic creditor'};
  const entryId=(await call(2,'save',{request_id:crypto.randomUUID(),entry_date:'2026-06-01',amount_cents:3490,details})).id;
  let entry=(await call(2,'read',{id:entryId})).entry;
  const request=crypto.randomUUID();await call(2,'reimburse',{id:entryId,revision:entry.revision,request_id:request,payment_date:'2026-10-10',amount_cents:3490});
  entry=(await call(2,'read',{id:entryId})).entry;
  const change={id:entryId,revision:entry.revision,details:{...entry.details,status:'À COMPENSAR'},track_advance:true};
  for(const status of ['À COMPENSAR','A REEMBOLSAR',' à   reembolsar '])assert.equal(isPayableStatus(status),true);
  await assert.rejects(()=>call(2,'save',change),/REOPEN_CONFIRM_REQUIRED/);
  await assert.rejects(()=>call(2,'save',{...change,reopen_confirmed:true,reopen_amount_cents:3400,reopen_reason:'Correction'}),/REOPEN_CONFIRM_REQUIRED/);
  await assert.rejects(()=>call(4,'save',{...change,reopen_confirmed:true,reopen_amount_cents:3490,reopen_reason:'Correction'}),/ACCESS_DENIED/);
  assert.equal((await call(2,'read',{id:entryId})).reimbursements.length,1);
  const result=await call(2,'save',{...change,reopen_confirmed:true,reopen_amount_cents:3490,reopen_reason:'Recorded payment was incorrect'});
  assert.equal(result.reversed_cents,3490);assert.equal(result.action,'save');
  const read=await call(2,'read',{id:entryId});entry=read.entry;
  assert.equal(read.reimbursements.length,0);assert.equal(read.reimbursement_reversals.length,1);assert.equal(read.reimbursement_reversals[0].amount_cents,3490);
  assert.equal(entry.financial_status,'A reembolsar');assert.equal(entry.outgoing_cents,0);assert.equal(entry.advance_cents,3490);
  assert.equal(await scalar('SELECT count(*)::integer FROM finance_reimbursements WHERE entry_id=$1',[entryId]),1,'payment row retained');
  assert.equal(read.audit.filter(a=>a.action==='reverse_reimbursements').length,1);
  const dashboard=await call(2,'dashboard',{year:2026,as_of:'2026-12-12'});
  assert.equal(dashboard.current.reimbursement_cents,0);assert.equal(dashboard.current.cash_cents,0);assert.equal(dashboard.current.outstanding_cents,3490);
  assert.equal(dashboard.creditors[0].outstanding_cents,3490);assert.equal(dashboard.months[9].reimbursement_cents,0);
  const list=await call(2,'list',{year:2026});assert.equal(list.items[0].reimbursed_cents,0);assert.equal(list.summary.reimbursement_cash_cents,0);assert.equal(list.summary.outstanding_cents,3490);
  assert.equal((await call(2,'years',{year:2026})).snapshot.payable_cents,3490);
  await assert.rejects(()=>call(2,'save',{...change,reopen_confirmed:true,reopen_amount_cents:3490,reopen_reason:'Retry'}),/STALE/);
  // Replaying the original request must not recreate its reversed payment.
  await call(2,'reimburse',{id:entryId,revision:entry.revision,request_id:request,payment_date:'2026-10-10',amount_cents:3490});
  assert.equal((await call(2,'read',{id:entryId})).reimbursements.length,0);
  entry=(await call(2,'read',{id:entryId})).entry;
  await call(2,'reimburse',{id:entryId,revision:entry.revision,request_id:crypto.randomUUID(),payment_date:'2026-12-12',amount_cents:1000});
  entry=(await call(2,'read',{id:entryId})).entry;
  await call(2,'save',{id:entryId,revision:entry.revision,details:{...entry.details,status:'À REEMBOLSAR'},track_advance:true,reopen_confirmed:true,reopen_amount_cents:1000,reopen_reason:'Partial correction'});
  assert.equal((await call(2,'dashboard')).current.outstanding_cents,3490);
  entry=(await call(2,'read',{id:entryId})).entry;
  await call(2,'reimburse',{id:entryId,revision:entry.revision,request_id:crypto.randomUUID(),payment_date:'2026-12-12',amount_cents:3490});
  entry=(await call(2,'read',{id:entryId})).entry;
  await db.query("INSERT INTO finance_periods VALUES(2026,now(),$1,'{}','Synthetic closed year',null)",[id(2)]);
  await assert.rejects(()=>call(2,'save',{id:entryId,revision:entry.revision,details:{...entry.details,status:'À REEMBOLSAR'},track_advance:true,reopen_confirmed:true,reopen_amount_cents:3490,reopen_reason:'Closed year'}),/YEAR_CLOSED/);
  assert.equal((await call(2,'read',{id:entryId})).reimbursements.length,1);
  await assert.rejects(()=>db.exec('SET ROLE authenticated; SELECT * FROM finance_active_reimbursements'),/permission denied/);
 }finally{await db.close();}
});

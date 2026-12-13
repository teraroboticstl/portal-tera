import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';

test('authorized amount corrections preserve evidence and audit, update balances, and retain reimbursement and closing guards',async()=>{
 const {db,call,id,scalar}=await financeDatabase();
 try{
  for(const name of ['classification_and_dashboard','import_reclassification','total_reimbursements','year_closing','z_creditor_filter','zz_payable_status','zzz_reopen_reimbursements','zzzz_edit_amounts'])await db.exec(await fs.readFile(new URL('../supabase/migrations/20261212_finance_'+name+'.sql',import.meta.url),'utf8'));
  const hash='a'.repeat(64);await db.query("INSERT INTO finance_imports VALUES($1,'synthetic.xlsx',$2,'{}','[]',$3,now())",[hash,JSON.stringify({original:48824}),id(2)]);
  const entry=(await db.query("INSERT INTO finance_entries(source_hash,fiscal_year,entry_date,details,outgoing_cents,created_by,updated_by) VALUES($1,2026,'2026-10-22',$2,48824,$3,$3) RETURNING *",[hash,JSON.stringify({kind:'historical',funding:'historical',description:'Synthetic correction',counterparty:'Synthetic creditor',status:'PAGO'}),id(2)])).rows[0];
  await call(2,'attach',{entry_id:entry.id,file_id:'synthetic_receipt_123',filename:'receipt.pdf',mime_type:'application/pdf',size_bytes:10,purpose:'receipt'});
  async function change(e,amounts,extra={}){return call(2,'save',{id:e.id,revision:e.revision,details:e.details,track_advance:e.track_advance,amounts:{incoming_cents:e.incoming_cents,outgoing_cents:e.outgoing_cents,advance_cents:e.advance_cents,in_kind_cents:e.details.in_kind_cents||0,...amounts},amount_correction_reason:'Corrected source entry amount',...extra});}
  let e=(await call(2,'read',{id:entry.id})).entry;
  await assert.rejects(()=>change(e,{outgoing_cents:5824},{amount_correction_reason:''}),/AMOUNT_REASON_REQUIRED/);
  for(const value of [-1,1.2,'5824',100000000001])await assert.rejects(()=>change(e,{outgoing_cents:value}),/INVALID_AMOUNT/);
  await assert.rejects(()=>change(e,{incoming_cents:5824}),/AMOUNT_CLASSIFICATION/);
  await assert.rejects(()=>call(4,'save',{id:e.id,revision:e.revision,details:e.details,amounts:{incoming_cents:0,outgoing_cents:5824,advance_cents:0,in_kind_cents:0}}),/ACCESS_DENIED/);
  const saved=await change(e,{outgoing_cents:5824});assert.equal(saved.amounts_corrected,true);
  let read=await call(2,'read',{id:e.id});e=read.entry;
  assert.equal(e.outgoing_cents,5824);assert.equal(e.id,entry.id);assert.equal(e.entry_date,'2026-10-22');assert.equal(read.attachments.length,1);
  const audit=read.amount_corrections[0];assert.equal(audit.before_amounts.outgoing_cents,48824);assert.equal(audit.after_amounts.outgoing_cents,5824);
  assert.deepEqual(await scalar('SELECT archive FROM finance_imports WHERE source_hash=$1',[hash]),{original:48824});
  let dash=await call(2,'dashboard',{year:2026,as_of:'2026-12-12'});assert.equal(dash.current.outgoing_cents,5824);assert.equal(dash.current.cash_cents,-5824);assert.equal(dash.months[9].outgoing_cents,5824);
  assert.equal((await call(2,'list',{year:2026})).summary.cash_outgoing_cents,5824);
  assert.equal((await call(2,'years',{year:2026})).snapshot.cash_cents,-5824);
  await assert.rejects(()=>change({...e,revision:entry.revision},{outgoing_cents:1}),/STALE/);
  await change(e,{outgoing_cents:6000},{details:{...e.details,kind:'advance',funding:'personal_loan',status:'À REEMBOLSAR'}});e=(await call(2,'read',{id:e.id})).entry;
  assert.equal(e.advance_cents,6000);assert.equal(e.outgoing_cents,0);
  await call(2,'reimburse',{id:e.id,revision:e.revision,request_id:crypto.randomUUID(),payment_date:'2026-12-12',amount_cents:3000});e=(await call(2,'read',{id:e.id})).entry;
  await assert.rejects(()=>change(e,{advance_cents:2000}),/AMOUNT_BELOW_REIMBURSED/);
  assert.equal((await call(2,'read',{id:e.id})).entry.advance_cents,6000);
  await change(e,{advance_cents:4000});e=(await call(2,'read',{id:e.id})).entry;assert.equal(e.details.status,'REEMBOLSO PARCIAL');
  assert.equal((await call(2,'dashboard')).current.outstanding_cents,1000);
  for(const kind of ['income','loan_cash','in_kind']){
   const newId=(await call(2,'save',{request_id:crypto.randomUUID(),entry_date:'2026-12-01',amount_cents:1000,details:{kind,funding:kind==='loan_cash'?'personal_loan':'team',description:'Synthetic '+kind,counterparty:'Synthetic'}})).id;
   const row=(await call(2,'read',{id:newId})).entry;
   await change(row,kind==='income'?{incoming_cents:2000}:kind==='loan_cash'?{incoming_cents:2000,advance_cents:2000}:{in_kind_cents:2000});
   const updated=(await call(2,'read',{id:newId})).entry;
   assert.equal(kind==='in_kind'?updated.details.in_kind_cents:updated.incoming_cents,2000);
  }
  await db.query("INSERT INTO finance_periods VALUES(2026,now(),$1,'{}','Synthetic closed year',null)",[id(2)]);
  await assert.rejects(()=>change(e,{advance_cents:5000}),/YEAR_CLOSED/);
  assert.equal((await call(2,'read',{id:e.id})).entry.advance_cents,4000);
  await assert.rejects(()=>db.exec("SET ROLE authenticated; SELECT portal_finance_before_amount_correction('list','{}')"),/permission denied/);
 }finally{await db.close();}
});

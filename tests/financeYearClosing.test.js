import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';

test('historical carry settlement preserves cash, closes history, and future closing transports cash and outstanding obligations once',async()=>{
 const {db,call,id,scalar}=await financeDatabase();
 try{
  for(const f of ['20261212_finance_classification_and_dashboard.sql','20261212_finance_import_reclassification.sql','20261212_finance_total_reimbursements.sql','20261212_finance_year_closing.sql','20261212_finance_z_creditor_filter.sql'])await db.exec(await fs.readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'));
  const hash='e'.repeat(64),archive={original:'preserved'};
  await db.query("INSERT INTO finance_imports VALUES($1,'synthetic.xlsx',$2,'{}','[]',$3,now())",[hash,JSON.stringify(archive),id(2)]);
  let row=0;
  async function original(year,description,incoming=0,outgoing=0,creditor='Synthetic creditor'){
   row++;return (await db.query("INSERT INTO finance_entries(source_hash,source_key,source_sheet,source_row,fiscal_year,details,incoming_cents,outgoing_cents,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING id",[hash,'synthetic:'+row,'Synthetic '+year,row,year,JSON.stringify({kind:'historical',funding:'historical',description,counterparty:creditor,status:'PAGO'}),incoming,outgoing,id(2)])).rows[0].id;
  }
  await original(2024,'Synthetic income',100);await original(2024,'Synthetic expense',0,100);
  await original(2025,'Synthetic income',10100);await original(2025,'Saldo devedor',0,100);
  const a=await original(2026,'Restantes à pagar de 2025',0,2000,'Synthetic A'),b=await original(2026,'Restantes à pagar de 2025',0,3000,'Synthetic B'),opening=await original(2026,'Saldo 2025',10000);
  const before=(await call(2,'dashboard')).current.cash_cents;
  const init={payables:[{id:a},{id:b}],opening_id:opening,payment_date:'2026-10-10'};
  await assert.rejects(call(4,'historical_initialize',init),/FINANCE_ACCESS_DENIED/);
  await assert.rejects(call(2,'historical_initialize',{...init,opening_id:a}),/FINANCE_REVIEW_REQUIRED/);
  assert.equal(await scalar('SELECT count(*)::integer FROM finance_reimbursements'),0,'failed historical initialization rolls back both settlements');
  assert.equal((await call(2,'read',{id:a})).entry.outgoing_cents,2000);
  await call(2,'historical_initialize',init);
  assert.equal((await call(2,'dashboard')).current.cash_cents,before);
  for(const entryId of [a,b]){const p=await call(2,'read',{id:entryId});assert.equal(p.entry.outgoing_cents,0);assert.equal(p.entry.financial_status,'Reembolsado');assert.equal(p.reimbursements[0].payment_date,'2026-10-10');assert.equal(p.entry.source_hash,hash);}
  assert.equal((await call(2,'read',{id:opening})).entry.details.kind,'opening');
  assert.deepEqual(await scalar('SELECT archive FROM finance_imports WHERE source_hash=$1',[hash]),archive);
  let years=await call(2,'years',{year:2026});assert.deepEqual(years.periods.map(p=>p.fiscal_year),[2025,2024]);assert.equal(years.periods[0].snapshot.payable_cents,5000);assert.equal(years.periods[0].opening_entry_id,opening);
  const filtered=await call(2,'list',{year:2026,counterparty:' synthetic a '});assert.equal(filtered.items.length,1);assert.equal(filtered.summary.reimbursement_cash_cents,2000);assert.equal(filtered.summary.cash_outgoing_cents,0);assert.equal(filtered.reimbursements.length,1);assert.ok(filtered.counterparties.includes('Synthetic B'));
  assert.equal(years.periods[0].snapshot.candidates[0].description,'Saldo devedor');assert.equal(years.snapshot.opening_cents,10000);assert.equal(years.snapshot.payable_cents,0);
  await assert.rejects(call(2,'historical_initialize',init),/FINANCE_ALREADY_CLOSED/);
  await assert.rejects(call(2,'save',{request_id:crypto.randomUUID(),entry_date:'2025-12-01',amount_cents:100,details:{kind:'income',funding:'team',description:'Blocked'}}),/FINANCE_YEAR_CLOSED/);
  const openEntry=(await call(2,'read',{id:opening})).entry;
  await assert.rejects(call(2,'void',{id:opening,revision:openEntry.revision,reason:'Synthetic cancellation'}),/FINANCE_OPENING_PROTECTED/);
  const create=async(kind,amount)=>call(2,'commitment_create',{request_id:crypto.randomUUID(),kind,origin_year:2025,recorded_year:2026,description:'Synthetic '+kind,counterparty:'Synthetic party',amount_cents:amount});
  const payable=await create('payable',1200),receivable=await create('receivable',2400);
  const cashBefore=(await call(2,'dashboard')).current.cash_cents;
  years=await call(2,'years',{year:2026});assert.equal(years.snapshot.payable_cents,1200);assert.equal(years.snapshot.receivable_cents,2400);assert.equal(years.snapshot.cash_cents,cashBefore);
  let c=years.commitments.find(c=>c.id===receivable.id);const receipt={id:c.id,revision:c.revision,request_id:crypto.randomUUID(),amount_cents:400,payment_date:'2026-12-12'};
  await call(2,'commitment_settle',receipt);await call(2,'commitment_settle',receipt);
  assert.equal((await call(2,'dashboard')).current.cash_cents,cashBefore+400);
  years=await call(2,'years',{year:2026});assert.equal(years.snapshot.receivable_cents,2000);
  c=years.commitments.find(c=>c.id===payable.id);await call(2,'commitment_settle',{id:c.id,revision:c.revision,request_id:crypto.randomUUID(),amount_cents:200,payment_date:'2026-12-12'});
  let preview=await call(2,'close_preview',{year:2026});assert.equal(preview.snapshot.payable_cents,1000);
  await create('receivable',100);
  await assert.rejects(call(2,'close_year',{year:2026,token:preview.token,confirm:true}),/FINANCE_STALE/);
  preview=await call(2,'close_preview',{year:2026});const finalCash=preview.snapshot.cash_cents;
  const pending=await original(2026,'Synthetic hidden expense',0,500);await db.query('UPDATE finance_entries SET included=false WHERE id=$1',[pending]);
  preview=await call(2,'close_preview',{year:2026});
  await assert.rejects(call(2,'close_year',{year:2026,token:preview.token,confirm:true}),/FINANCE_PENDING_REVIEW/);
  await call(2,'close_year',{year:2026,token:preview.token,confirm:true,exclude_pending:true});
  const next=await call(2,'years',{year:2027});assert.equal(next.snapshot.opening_cents,finalCash);assert.equal(next.snapshot.cash_cents,finalCash);assert.equal(next.snapshot.payable_cents,1000);assert.equal(next.snapshot.receivable_cents,2100);
  assert.equal(await scalar("SELECT count(*)::integer FROM finance_entries WHERE fiscal_year=2027 AND details->>'kind'='opening'"),1);
  await assert.rejects(call(2,'close_year',{year:2026,token:preview.token,confirm:true}),/FINANCE_ALREADY_CLOSED/);
  c=next.commitments.find(c=>c.id===receivable.id);
  await assert.rejects(call(2,'commitment_settle',{id:c.id,revision:c.revision,request_id:crypto.randomUUID(),amount_cents:100,payment_date:'2026-12-12'}),/FINANCE_YEAR_CLOSED/);
  await call(2,'commitment_settle',{id:c.id,revision:c.revision,request_id:crypto.randomUUID(),amount_cents:2000,payment_date:'2027-01-10'});
  c=(await call(2,'years',{year:2027})).commitments.find(c=>c.id===payable.id);
  await call(2,'commitment_settle',{id:c.id,revision:c.revision,request_id:crypto.randomUUID(),amount_cents:1000,payment_date:'2027-01-10'});
  const after=await call(2,'years',{year:2027});assert.equal(after.snapshot.cash_cents,finalCash+1000);assert.equal(after.snapshot.payable_cents,0);assert.equal(after.snapshot.receivable_cents,100);
  await db.exec('SET ROLE authenticated');try{for(const table of ['finance_periods','finance_commitments','finance_receipts'])await assert.rejects(scalar('SELECT count(*) FROM '+table),/permission denied/);await assert.rejects(scalar('SELECT finance_year_snapshot(2026)'),/permission denied/);}finally{await db.exec('RESET ROLE');}
 }finally{await db.close();}
});

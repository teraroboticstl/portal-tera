import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';

test('imported purchases can be explicitly reclassified without losing originals, validation, evidence or repayment protection',async()=>{
 const {db,call,id,scalar}=await financeDatabase();
 try{
  for(const file of ['20261212_finance_classification_and_dashboard.sql','20261212_finance_import_reclassification.sql'])await db.exec(await fs.readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  const hash='d'.repeat(64),archive={originalOutgoing:18790};
  await db.query("INSERT INTO finance_imports VALUES($1,'synthetic.xlsx',$2,'{}','[]',$3,now())",[hash,JSON.stringify(archive),id(2)]);
  const details={kind:'historical',funding:'personal_loan',description:'Synthetic imported purchase',counterparty:'Synthetic creditor',status:'À PAGAR'};
  const row=(await db.query("INSERT INTO finance_entries(source_hash,source_key,source_sheet,source_row,fiscal_year,entry_date,details,outgoing_cents,included,created_by,updated_by) VALUES($1,'synthetic','Synthetic sheet',93,2026,'2026-08-05',$2,18790,false,$3,$3) RETURNING id",[hash,JSON.stringify(details),id(2)])).rows[0].id;
  await call(2,'attach',{entry_id:row,file_id:'synthetic_file_123',filename:'invoice.pdf',mime_type:'application/pdf',size_bytes:100,purpose:'invoice'});
  let before=(await call(2,'read',{id:row})).entry;
  await call(2,'save',{id:row,revision:before.revision,details:{...details,funding:'historical'},track_advance:false});
  before=(await call(2,'read',{id:row})).entry;assert.equal(before.outgoing_cents,18790,'reproduces old imported metadata-only save');
  await assert.rejects(call(4,'reclassify_purchase',{id:row,revision:before.revision,details:{...details,kind:'advance'}}),/FINANCE_ACCESS_DENIED/);
  const saved=await call(2,'save',{id:row,revision:before.revision,details,track_advance:false});assert.equal(saved.action,'save');
  let packet=await call(2,'read',{id:row});let after=packet.entry;
  assert.equal(after.outgoing_cents,0);assert.equal(after.advance_cents,18790);assert.equal(after.track_advance,true);assert.equal(after.included,false,'reclassification never validates hidden rows');
  assert.equal(after.source_hash,hash);assert.equal(after.source_row,93);assert.equal(after.entry_date,'2026-08-05');assert.equal(packet.attachments.length,1);
  for(const status of ['REEMBOLSADO','À REEMBOLSAR']){
   await call(2,'save',{id:row,revision:after.revision,details:{...after.details,status},track_advance:true});
   after=(await call(2,'read',{id:row})).entry;
   assert.equal(after.details.status,status,'metadata-only editing preserves the editable sheet status');
   assert.equal(after.advance_cents,18790);assert.equal(after.outgoing_cents,0);assert.equal(after.included,false);
  }
  assert.deepEqual(await scalar('SELECT archive FROM finance_imports WHERE source_hash=$1',[hash]),archive);
  assert.equal((await call(2,'dashboard')).current.outstanding_cents,0);
  await assert.rejects(call(2,'reclassify_purchase',{id:row,revision:before.revision,details:{...details,kind:'advance'}}),/FINANCE_STALE/);
  await call(2,'validate',{id:row,revision:after.revision});after=(await call(2,'read',{id:row})).entry;
  assert.equal((await call(2,'dashboard')).current.outstanding_cents,18790);
  await call(2,'reclassify_purchase',{id:row,revision:after.revision,details:{...details,kind:'expense',funding:'team'}});after=(await call(2,'read',{id:row})).entry;
  assert.equal(after.outgoing_cents,18790);assert.equal(after.advance_cents,0);assert.equal(after.included,true);
  await call(2,'reclassify_purchase',{id:row,revision:after.revision,details:{...details,kind:'advance'}});after=(await call(2,'read',{id:row})).entry;
  await call(2,'reimburse',{id:row,revision:after.revision,request_id:crypto.randomUUID(),amount_cents:500,payment_date:'2026-12-12'});after=(await call(2,'read',{id:row})).entry;
  await assert.rejects(call(2,'reclassify_purchase',{id:row,revision:after.revision,details:{...details,kind:'expense',funding:'team'}}),/FINANCE_HAS_REIMBURSEMENTS/);
  const count=await scalar('SELECT count(*)::integer FROM finance_entries');
  await assert.rejects(call(2,'reclassify_purchase',{id:row,revision:after.revision,details:{...details,kind:'income'}}),/FINANCE_REVIEW_REQUIRED/);
  assert.equal(await scalar('SELECT count(*)::integer FROM finance_entries'),count);
  assert.equal((await call(2,'read',{id:row})).audit.filter(a=>a.action==='reclassify_purchase').length,3);
 }finally{await db.close();}
});

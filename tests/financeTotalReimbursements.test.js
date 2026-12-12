import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';

test('total reimbursements are atomic, locked to confirmed balances, idempotent, private and counted once',async()=>{
 const {db,call,scalar}=await financeDatabase();
 try{
  for(const f of ['20261212_finance_classification_and_dashboard.sql','20261212_finance_import_reclassification.sql','20261212_finance_total_reimbursements.sql'])await db.exec(await fs.readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'));
  const create=async amount=>(await call(2,'save',{request_id:crypto.randomUUID(),entry_date:'2026-12-01',amount_cents:amount,details:{kind:'advance',funding:'personal_loan',description:'Synthetic personal purchase',counterparty:'Synthetic creditor'}})).id;
  const a=await create(2500),b=await create(3333);
  let r=(await call(2,'read',{id:a})).entry;
  await call(2,'reimburse',{id:a,revision:r.revision,request_id:crypto.randomUUID(),amount_cents:500,payment_date:'2026-12-02'});
  async function prepare(ids){const items=[];for(const id of ids){const packet=await call(2,'read',{id});const e=packet.entry;items.push({id,revision:e.revision,balance_cents:e.advance_cents-packet.reimbursements.reduce((s,p)=>s+p.amount_cents,0),request_id:crypto.randomUUID()});}return {items,total_cents:items.reduce((s,i)=>s+i.balance_cents,0),payment_date:'2026-12-12'};}
  const batch=await prepare([a,b]);assert.equal(batch.total_cents,5333);
  for(const n of [3,4,5,6,7,8,10])await assert.rejects(call(n,'reimburse_total',batch),/FINANCE_ACCESS_DENIED/);
  await assert.rejects(call(2,'reimburse_total',{...batch,total_cents:1}),/FINANCE_BATCH_CHANGED/);
  await assert.rejects(call(2,'reimburse_total',{...batch,items:[batch.items[0],batch.items[0]]}),/FINANCE_INVALID/);
  const stale=structuredClone(batch);stale.items[1].revision+=1;
  await assert.rejects(call(2,'reimburse_total',stale),/FINANCE_STALE/);
  assert.equal(await scalar('SELECT count(*)::integer FROM finance_reimbursements'),1);
  await db.exec("CREATE FUNCTION fail_second() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.amount_cents=3333 THEN RAISE EXCEPTION 'SYNTHETIC_FAILURE';END IF;RETURN NEW;END$$;CREATE TRIGGER synthetic_failure BEFORE INSERT ON finance_reimbursements FOR EACH ROW EXECUTE FUNCTION fail_second();");
  await assert.rejects(call(2,'reimburse_total',batch),/SYNTHETIC_FAILURE/);
  assert.equal(await scalar('SELECT count(*)::integer FROM finance_reimbursements'),1,'first reimbursement rolls back when the second fails');
  await db.exec('DROP TRIGGER synthetic_failure ON finance_reimbursements;DROP FUNCTION fail_second();');
  const result=await call(2,'reimburse_total',batch);assert.equal(result.count,2);assert.equal(result.total_cents,5333);assert.equal(result.already_recorded,false);
  const replay=await call(2,'reimburse_total',batch);assert.equal(replay.already_recorded,true);assert.equal(await scalar('SELECT count(*)::integer FROM finance_reimbursements'),3);
  const altered=structuredClone(batch);altered.payment_date='2026-12-11';await assert.rejects(call(2,'reimburse_total',altered),/FINANCE_BATCH_CHANGED/);
  for(const id of [a,b]){const entry=(await call(2,'read',{id})).entry;assert.equal(entry.financial_status,'Reembolsado');assert.equal(entry.outgoing_cents,0,'purchase is never duplicated as a cash expense');}
  const dashboard=await call(2,'dashboard');assert.equal(dashboard.current.outstanding_cents,0);assert.equal(dashboard.current.reimbursement_cents,5833);assert.equal(dashboard.current.cash_cents,-5833);
  const list=await call(2,'list',{year:2026});assert.equal(list.summary.reimbursement_cash_cents,5833);assert.equal(list.summary.cash_outgoing_cents,0);
  const pending=await create(1000);await db.query('UPDATE finance_entries SET included=false WHERE id=$1',[pending]);await assert.rejects(call(2,'reimburse_total',await prepare([pending])),/FINANCE_NOT_REIMBURSABLE/);
  await db.exec('SET ROLE authenticated');try{await assert.rejects(scalar("SELECT portal_finance_before_total_reimbursement('list','{}')"),/permission denied/);}finally{await db.exec('RESET ROLE');}
 }finally{await db.close();}
});

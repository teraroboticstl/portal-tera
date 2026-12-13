import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';

test('payable status activates the specified creditor debt while retaining payments, review and closing protections',async()=>{
 const {db,call,id,scalar}=await financeDatabase();
 try{
  for(const name of ['classification_and_dashboard','import_reclassification','total_reimbursements','year_closing','z_creditor_filter','zz_payable_status'])await db.exec(await fs.readFile(new URL('../supabase/migrations/20261212_finance_'+name+'.sql',import.meta.url),'utf8'));
  const hash='f'.repeat(64);await db.query("INSERT INTO finance_imports VALUES($1,'synthetic.xlsx','{}','{}','[]',$2,now())",[hash,id(2)]);
  async function create(included=true){return (await db.query("INSERT INTO finance_entries(source_hash,fiscal_year,entry_date,details,outgoing_cents,included,created_by,updated_by) VALUES($1,2026,'2026-06-01',$2,18790,$3,$4,$4) RETURNING *",[hash,JSON.stringify({kind:'historical',funding:'historical',status:'REEMBOLSADO',description:'Synthetic purchase',counterparty:'Test creditor'}),included,id(2)])).rows[0];}
  async function save(e,status='À REEMBOLSAR',extra={}){return call(2,'save',{id:e.id,revision:e.revision,details:{...e.details,status,...extra},track_advance:false});}
  let e=await create();const originalId=e.id;
  await assert.rejects(()=>call(4,'save',{id:e.id,revision:e.revision,details:{...e.details,status:'À REEMBOLSAR'},track_advance:true}),/ACCESS_DENIED/);
  await assert.rejects(()=>save(e,'À REEMBOLSAR',{counterparty:''}),/CREDITOR_REQUIRED/);
  const result=await save(e);assert.equal(result.action,'save');
  e=(await call(2,'read',{id:e.id})).entry;
  assert.equal(e.id,originalId);assert.equal(e.outgoing_cents,0);assert.equal(e.advance_cents,18790);assert.equal(e.track_advance,true);assert.equal(e.details.counterparty,'Test creditor');
  let dash=await call(2,'dashboard',{as_of:'2026-12-12'});assert.equal(dash.current.outstanding_cents,18790);assert.equal(dash.current.outgoing_cents,0);assert.equal(dash.creditors[0].name,'Test creditor');
  await assert.rejects(()=>save({...e,revision:1}),/STALE/);
  await call(2,'reimburse',{id:e.id,revision:e.revision,request_id:crypto.randomUUID(),payment_date:'2026-10-10',amount_cents:5000});e=(await call(2,'read',{id:e.id})).entry;
  await save(e);e=(await call(2,'read',{id:e.id})).entry;
  dash=await call(2,'dashboard',{as_of:'2026-12-12'});assert.equal(dash.current.outstanding_cents,13790);assert.equal(dash.current.reimbursement_cents,5000);
  await call(2,'reimburse',{id:e.id,revision:e.revision,request_id:crypto.randomUUID(),payment_date:'2026-10-11',amount_cents:13790});e=(await call(2,'read',{id:e.id})).entry;
  await assert.rejects(()=>save(e),/ALREADY_REIMBURSED/);
  assert.equal((await call(2,'read',{id:e.id})).reimbursements.length,2);
  let pending=await create(false);await save(pending,' a   reembolsar ');pending=(await call(2,'read',{id:pending.id})).entry;
  assert.equal(pending.included,false);assert.equal(pending.track_advance,true);assert.equal((await call(2,'dashboard')).current.outstanding_cents,0);
  await call(2,'validate',{id:pending.id,revision:pending.revision});assert.equal((await call(2,'dashboard')).current.outstanding_cents,18790);
  const closed=await create();await db.query("INSERT INTO finance_periods(fiscal_year,closed_by,snapshot,reason) VALUES(2026,$1,'{}','Synthetic closure')",[id(2)]);
  await assert.rejects(()=>save(closed),/YEAR_CLOSED/);
  assert.equal(await scalar('SELECT outgoing_cents FROM finance_entries WHERE id=$1',[closed.id]),18790);
  await assert.rejects(()=>db.exec("SET ROLE authenticated; SELECT public.portal_finance_before_payable_status('list','{}')"),/permission denied/);
 }finally{await db.close();}
});

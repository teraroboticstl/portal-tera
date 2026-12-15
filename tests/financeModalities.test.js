import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';
import {financeNuclei} from '../src/lib/finance.js';
test('modality sets normalize legacy combinations, filter membership, and edit closed-year metadata without cash changes',async()=>{
 const {db,call,id,scalar}=await financeDatabase();
 try{
  for(const name of ['classification_and_dashboard','import_reclassification','total_reimbursements','year_closing','z_creditor_filter','zz_payable_status','zzz_reopen_reimbursements','zzzz_edit_amounts'])await db.exec(await fs.readFile(new URL('../supabase/migrations/20261212_finance_'+name+'.sql',import.meta.url),'utf8'));
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261215_finance_reverse_reimbursement.sql',import.meta.url),'utf8'));
  const create=async nucleus=>(await call(2,'save',{request_id:crypto.randomUUID(),entry_date:'2026-06-01',amount_cents:1000,details:{kind:'expense',funding:'team',description:'Synthetic modality',nucleus}})).id;
  const entry=await create('TODAS');const legacy=await create('F1S');
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261215_finance_z_modalities.sql',import.meta.url),'utf8'));
  let e=(await call(2,'read',{id:entry})).entry;
  assert.equal(e.details.nucleus,'OBR-FLL-FTC-FRC');assert.equal(e.outgoing_cents,1000);
  assert.equal((await call(2,'read',{id:legacy})).entry.details.nucleus,'F1S');
  for(const value of ['OBR','FLL','FTC','FRC'])assert.equal((await call(2,'list',{year:2026,nucleus:value})).items.length,1);
  assert.equal((await call(2,'list',{year:2026,nucleus:'FLL'})).summary.outgoing_cents,1000);
  const next=await create('FTC / OBR');assert.equal((await call(2,'read',{id:next})).entry.details.nucleus,'OBR-FTC');
  const data={id:entry,revision:e.revision,nucleus:'FRC-OBR',amount_cents:999999};
  for(const n of [3,4,5,6,7,8,10])await assert.rejects(()=>call(n,'set_modalities',data),/ACCESS_DENIED/);
  await assert.rejects(()=>call(2,'set_modalities',{...data,nucleus:'F1S'}),/INVALID/);
  await db.query("INSERT INTO finance_periods VALUES(2026,now(),$1,'{}','Synthetic closure',null)",[id(2)]);
  await call(2,'set_modalities',data);e=(await call(2,'read',{id:entry})).entry;
  assert.equal(e.details.nucleus,'OBR-FRC');assert.equal(e.outgoing_cents,1000);assert.equal(e.revision,data.revision+1);
  await assert.rejects(()=>call(2,'set_modalities',data),/STALE/);
  assert.equal((await call(2,'list',{year:2026,nucleus:'FLL'})).items.length,0);
  assert.equal(await scalar("SELECT count(*)::int FROM finance_audit WHERE action='set_modalities'"),1);
  for(const text of ['TODAS','FTC / OBR','FLL-FTC-FRC','F1S',''])assert.deepEqual(await scalar('SELECT finance_nuclei($1)',[text]),financeNuclei(text));
 }finally{await db.close();}
});

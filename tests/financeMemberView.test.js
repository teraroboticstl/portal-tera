import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';
import {canReadSharedFinance,canEditFinance} from '../src/lib/finance.js';
test('shared finance requires approved verified membership, exposes only safe read projections, and never grants writes or archives',async()=>{
 const {db,call,id,scalar}=await financeDatabase();
 try{
  for(const name of ['classification_and_dashboard','import_reclassification','total_reimbursements','year_closing','z_creditor_filter','zz_payable_status','zzz_reopen_reimbursements','zzzz_edit_amounts'])await db.exec(await fs.readFile(new URL('../supabase/migrations/20261212_finance_'+name+'.sql',import.meta.url),'utf8'));
  for(const name of ['reverse_reimbursement','z_modalities','zz_cost_centers','zzz_income_origins'])await db.exec(await fs.readFile(new URL('../supabase/migrations/20261215_finance_'+name+'.sql',import.meta.url),'utf8'));
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261216_finance_description_review.sql',import.meta.url),'utf8'));
  const entry=(await call(2,'save',{request_id:crypto.randomUUID(),entry_date:'2026-06-01',amount_cents:1000,details:{description:'Synthetic shared entry',cost_center:'Peças e componentes',nucleus:'FLL-FTC',kind:'expense',funding:'team',notes:'PRIVATE_NOTES',document_ref:'PRIVATE_DOCUMENT'}})).id;
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261216_finance_member_view.sql',import.meta.url),'utf8'));
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261218_finance_access_levels.sql',import.meta.url),'utf8'));
  async function view(n,action,data={}){await db.exec('SET ROLE authenticated');try{await db.query("SELECT set_config('test.actor',$1,false)",[id(n)]);return await scalar('SELECT portal_finance_view($1,$2)',[action,JSON.stringify(data)]);}finally{await db.exec('RESET ROLE');}}
  for(const actor of [1,2,3,4,5,8]){
   const packet=await view(actor,'list',{year:2026});assert.equal(packet.items[0].id,entry);assert.equal(packet.summary.count,1);assert.equal(packet.items[0].details.nucleus,'FLL-FTC');
   assert.doesNotMatch(JSON.stringify(packet),/PRIVATE_NOTES|PRIVATE_DOCUMENT|created_by|updated_by|source_hash|archive|attachments/);
   const dashboard=await view(actor,'dashboard',{year:2026});assert.equal(dashboard.current.outgoing_cents,1000);assert.equal(dashboard.modality_costs.reduce((sum,r)=>sum+r.total_cents,0),1000);assert.ok(dashboard.current.income_sources);assert.equal(dashboard.classification_reviews,undefined);
   for(const action of ['save','void','reimburse','reimburse_total','reverse_reimbursement','set_modalities','set_cost_center','set_income_origin','import','archive','read','years','close_year'])await assert.rejects(()=>view(actor,action,{id:entry}),/READ_ONLY/);
  }
  await assert.rejects(()=>view(4,'list',{year:2026,search:'PRIVATE_NOTES'}),/READ_ONLY/);
  for(const actor of [6,7,10])await assert.rejects(()=>view(actor,'list'),/ACCESS_DENIED/);
  for(const actor of [3,4,8])await assert.rejects(()=>call(actor,'list'),/ACCESS_DENIED/,'existing administrative API remains restricted');
  assert.equal(canEditFinance({status:'approved',access_level:'leader',email:'teraroboticstl@gmail.com'}),false);
  assert.equal((await call(1,'read',{id:entry})).entry.id,entry);
  for(const action of ['save','void','reimburse','reverse_reimbursement','set_cost_center','set_income_origin','confirm_classification_review','close_year','attach','import'])await assert.rejects(()=>call(1,action,{id:entry}),/TECHNICIAN_REQUIRED/);
  const e=(await call(2,'read',{id:entry})).entry;await call(2,'set_modalities',{id:entry,revision:e.revision,nucleus:'OBR'});assert.equal((await call(2,'read',{id:entry})).entry.details.nucleus,'OBR');
  const privateFunctions=(await db.query("SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'finance_view_impl_%'")).rows;
  for(const {proname} of privateFunctions)assert.equal(await scalar("SELECT has_function_privilege('authenticated',$1,'EXECUTE')",['public.'+proname+'(text,jsonb)']),false);
  await assert.rejects(()=>db.exec('SET ROLE authenticated; SELECT * FROM finance_entries'),/permission denied/);await db.exec('RESET ROLE');
  assert.equal(await scalar('SELECT count(*)::int FROM finance_entries'),1);
  for(const level of ['public','student','trainee'])assert.equal(canReadSharedFinance({status:'approved',access_level:level}),false);
  for(const level of ['public','student','trainee']){
   await db.query('UPDATE profiles SET access_level=$1 WHERE id=$2',[level,id(1)]);
   await assert.rejects(()=>view(1,'list'),/ACCESS_DENIED/);
   await assert.rejects(()=>call(1,'list'),/ACCESS_DENIED/);
   assert.equal(canReadSharedFinance({status:'approved',access_level:level,email:'teraroboticstl@gmail.com'}),false);
  }
  for(const level of ['member','leader','management_readonly','technician']){
   assert.equal(canReadSharedFinance({status:'approved',access_level:level}),true);
   assert.equal(canEditFinance({status:'approved',access_level:level}),level==='technician');
   assert.equal(canReadSharedFinance({status:'pending',access_level:level}),false);
  }
 }finally{await db.close();}
});

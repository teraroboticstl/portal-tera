import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {financeDatabase} from './helpers/financeDatabase.js';

test('income sources reconcile cash, preserve historical amounts, and metadata review corrects only classifications with private audit',async()=>{
 const {db,call,id,scalar}=await financeDatabase();
 try{
  for(const name of ['classification_and_dashboard','import_reclassification','total_reimbursements','year_closing','z_creditor_filter','zz_payable_status','zzz_reopen_reimbursements','zzzz_edit_amounts'])await db.exec(await fs.readFile(new URL('../supabase/migrations/20261212_finance_'+name+'.sql',import.meta.url),'utf8'));
  for(const name of ['reverse_reimbursement','z_modalities'])await db.exec(await fs.readFile(new URL('../supabase/migrations/20261215_finance_'+name+'.sql',import.meta.url),'utf8'));
  const create=async(description,amount=1000,center='DECORAÇÃO',nucleus='TODAS',kind='income',funding='team',date='2026-06-01')=>(await call(2,'save',{request_id:crypto.randomUUID(),entry_date:date,amount_cents:amount,details:{description,cost_center:center,nucleus,kind,funding,counterparty:'Synthetic'}})).id;
  const sponsor=await create('Synthetic partner',20000,'PATROCÍNIO');
  const campaign=await create('Rifas',30000,'');
  const sesi=await create('Aporte financeiro SESI',10000,'');
  const unknown=await create('Synthetic unclear income',400,'PEÇAS');
  const opening=await create('Saldo anterior',1000,'ANO ANTERIOR','TODAS','opening');
  const loan=await create('Synthetic cash loan',800,'EMPRÉSTIMOS','TODAS','loan_cash','personal_loan');
  const gift=await create('Aporte SESI em equipamentos',5000,'EQUIPAMENTOS');
  const future=await create('Future cash',500,'','TODAS','income','sponsorship','2027-01-01');
  const pending=await create('Pending cash',600,'','TODAS','income','sponsorship');
  const cancelled=await create('Cancelled cash',700,'','TODAS','income','sponsorship');
  for(const recordId of [sponsor,campaign,sesi,unknown,gift])await db.query("UPDATE finance_entries SET details=details||'{\"funding\":\"historical\"}' WHERE id=$1",[recordId]);
  await db.query("UPDATE finance_entries SET details=details||'{\"kind\":\"in_kind\",\"status\":\"EM PEÇAS\"}' WHERE id=$1",[gift]);
  await db.query('UPDATE finance_entries SET included=false WHERE id=$1',[pending]);await db.query('UPDATE finance_entries SET voided=true WHERE id=$1',[cancelled]);
  const banners=await create('Banners FLL',1000,'DECORAÇÃO','TODAS','expense');
  const kit=await create('Kit de peças FTC e FRC',1000,'PEÇAS','TODAS','expense');
  const epi=await create('EPI - protetor auricular e máscara',1000,'PEÇAS','FRC','expense');
  const shop=await create('Sacolas lojinha Tera Jeep',1000,'CONSUMÍVEIS','TODAS','expense');
  const mixed=await create('1 PLA, 1 caderno engenharia FLL, botons',1000,'CONSUMÍVEIS','TODAS','expense');
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261215_finance_zz_cost_centers.sql',import.meta.url),'utf8'));
  const before=(await call(2,'dashboard',{as_of:'2026-12-15'})).current;
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261215_finance_zzz_income_origins.sql',import.meta.url),'utf8'));
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261216_finance_description_review.sql',import.meta.url),'utf8'));
  let dashboard=await call(2,'dashboard',{as_of:'2026-12-15'}),current=dashboard.current;
  for(const key of ['cash_cents','incoming_cents','outgoing_cents','outstanding_cents','reimbursement_cents'])assert.equal(current[key],before[key],key);
  assert.equal(current.income_sources.sponsorship.amount_cents,20000);assert.equal(current.income_sources.campaign.amount_cents,30000);assert.equal(current.income_sources.sesi.amount_cents,10000);assert.equal(current.income_sources.unclassified.amount_cents,400);assert.equal(current.income_sources.loan.amount_cents,800);assert.equal(current.income_sources.opening.amount_cents,1000);
  assert.equal(Object.values(current.income_sources).reduce((sum,v)=>sum+v.amount_cents,0),current.incoming_cents);
  assert.deepEqual(dashboard.income_origin_reviews.map(e=>e.id),[unknown]);
  assert.equal((await call(2,'read',{id:banners})).entry.details.nucleus,'FLL');
  assert.equal((await call(2,'read',{id:kit})).entry.details.nucleus,'FTC-FRC');
  assert.equal((await call(2,'read',{id:epi})).entry.details.cost_center,'Segurança e EPIs');
  assert.equal((await call(2,'read',{id:shop})).entry.details.cost_center,'Campanhas e arrecadação');
  let read=await call(2,'read',{id:mixed});assert.equal(read.entry.details.nucleus,'OBR-FLL-FTC-FRC');assert.ok(read.classification_review);
  for(const n of [3,4,5,6,7,8,10]){await assert.rejects(()=>call(n,'set_income_origin',{id:unknown,revision:1,funding:'sponsorship'}),/ACCESS_DENIED/);await assert.rejects(()=>call(n,'confirm_classification_review',{id:mixed,revision:read.entry.revision}),/ACCESS_DENIED/);}
  await db.query("INSERT INTO finance_periods VALUES(2026,now(),$1,'{}','Synthetic closed year',null)",[id(2)]);
  await call(2,'confirm_classification_review',{id:mixed,revision:read.entry.revision});assert.equal((await call(2,'read',{id:mixed})).classification_review,null);
  read=await call(2,'read',{id:unknown});const change={id:unknown,revision:read.entry.revision,funding:'institution',institution_name:'SESI',amount_cents:999999};
  await call(1,'set_income_origin',change);assert.equal((await call(2,'read',{id:unknown})).entry.incoming_cents,400);
  await assert.rejects(()=>call(1,'set_income_origin',change),/STALE/);
  read=await call(2,'read',{id:unknown});assert.equal(read.entry.details.institution_name,'SESI');
  assert.equal(await scalar("SELECT finance_details($1)->>'institution_name'",[JSON.stringify(read.entry.details)]),'SESI','ordinary saves retain the institution');
  await assert.rejects(()=>call(2,'set_income_origin',{...change,revision:read.entry.revision,institution_name:''}),/INVALID/);
  for(const recordId of [opening,loan]){const e=(await call(2,'read',{id:recordId})).entry;await assert.rejects(()=>call(2,'set_income_origin',{id:recordId,revision:e.revision,funding:'campaign'}),/INVALID/);}
  dashboard=await call(2,'dashboard',{as_of:'2026-12-15'});assert.equal(dashboard.current.income_sources.sesi.amount_cents,10400);assert.equal(dashboard.income_origin_reviews.length,0);
  assert.equal(await scalar("SELECT count(*)::int FROM finance_audit WHERE action IN ('classify_income_origin','review_description_classification') AND (before_record->'incoming_cents' IS DISTINCT FROM after_record->'incoming_cents' OR before_record->'outgoing_cents' IS DISTINCT FROM after_record->'outgoing_cents' OR before_record->'advance_cents' IS DISTINCT FROM after_record->'advance_cents')"),0);
  assert.ok(future&&gift);
 }finally{await db.close();}
});

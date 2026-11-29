// Real PostgreSQL execution in memory; no production URL, token or network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('private member registry: PostgreSQL permissions, import, ownership, links and concurrency', async t => {
  const db = new PGlite();
  const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const ids = {admin:uid(1),tech:uid(2),manager:uid(3),member:uid(4),trainee:uid(5),leader:uid(6),student:uid(7),pending:uid(8),other:uid(9)};
  const fields = [
    {key:'full_name',label:'Nome completo',kind:'text',self_fill:true,required:true},
    {key:'phone',label:'Telefone',kind:'text',self_fill:true,required:false},
    {key:'private_notes',label:'Observações técnicas',kind:'textarea',self_fill:false,required:false},
  ];
  const row = (source,email,name) => ({source_key:source,emails:email ? [email] : [],data:{full_name:name,phone:'',private_notes:'PRIVATE_TEST_NOTE'}});
  const batch = rows => ({version:1,fields,rows});
  async function scalar(sql,params=[]) {return Object.values((await db.query(sql,params)).rows[0])[0];}
  async function call(who,action,data={}) {
    await db.exec('SET ROLE authenticated');
    try {await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);return await scalar('SELECT public.team_registry($1,$2::jsonb)',[action,JSON.stringify(data)]);}
    finally {await db.exec('RESET ROLE');}
  }
  const denied = fn => assert.rejects(fn, error=>error.code==='42501');
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth,public TO anon,authenticated;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text UNIQUE,email_confirmed_at timestamptz);
      CREATE TABLE public.profiles(id uuid PRIMARY KEY,full_name text,email text,status text,role text,member_role text);
      CREATE TABLE public.portal_user_access(user_id uuid PRIMARY KEY,access_level text);
      CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM profiles WHERE id=auth.uid() AND status='approved' AND role='admin') $$;
      CREATE FUNCTION public.portal_management_assigned() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM portal_user_access WHERE user_id=auth.uid() AND access_level='management_readonly') $$;
      CREATE FUNCTION public.portal_management_reader() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT public.portal_management_assigned() AND EXISTS(SELECT 1 FROM profiles WHERE id=auth.uid() AND status='approved') $$;
      CREATE FUNCTION public.portal_access_level() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT access_level FROM portal_user_access WHERE user_id=auth.uid() $$;
    `);
    for(const [key,id] of Object.entries(ids)) {
      const email=key==='admin'?'teraroboticstl@gmail.com':`${key}@example.test`;
      const level={admin:'leader',tech:'technician',manager:'management_readonly',member:'member',trainee:'trainee',leader:'leader',student:'student',pending:'technician',other:'member'}[key];
      await db.query('INSERT INTO auth.users VALUES($1,$2,now())',[id,email]);
      await db.query('INSERT INTO profiles VALUES($1,$2,$3,$4,$5,$6)',[id,`Google ${key}`,email,key==='pending'?'pending':'approved',['admin','tech','leader'].includes(key)?'admin':'aluno',['admin','tech','leader'].includes(key)?'admin':'member']);
      await db.query('INSERT INTO portal_user_access VALUES($1,$2)',[id,level]);
    }
    const migration=await fs.readFile(new URL('../supabase/migrations/20261129_private_team_registry.sql',import.meta.url),'utf8');
    await db.exec(migration);

    await t.test('additive rollout starts disabled and does not modify profiles or access',async()=>{
      assert.equal((await call('member','own_status')).required,false);
      assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry'),0);
      assert.equal(await scalar('SELECT count(*)::integer FROM portal_user_access'),9);
      assert.equal(await scalar('SELECT full_name FROM profiles WHERE id=$1',[ids.member]),'Google member');
    });
    await t.test('no direct table access or helper access, including authenticated/anonymous actors',async()=>{
      for(const role of ['anon','authenticated']) {
        await db.exec(`SET ROLE ${role}`);
        try {
          for(const table of ['team_member_registry','team_registry_fields','team_registry_sources','team_registry_audit','team_registry_settings']) {
            await denied(()=>db.query(`SELECT * FROM public.${table}`));
            await denied(()=>db.query(`DELETE FROM public.${table}`));
          }
          await denied(()=>db.query('SELECT public.team_registry_is_member($1)',[ids.member]));
          await denied(()=>db.query("SELECT public.team_registry_clean_data('{}')"));
          if(role==='anon')await denied(()=>db.query("SELECT public.team_registry('list','{}')"));
        } finally {await db.exec('RESET ROLE');}
      }
    });
    await t.test('generic leader, students and ordinary members cannot read the registry; management cannot mutate',async()=>{
      for(const who of ['leader','student','member','trainee','pending'])await denied(()=>call(who,'list'));
      for(const action of ['activate','users','update','link','import','preview_import'])await denied(()=>call('manager',action,{enabled:true}));
      assert.equal((await call('manager','list')).can_edit,false);
      assert.equal((await call('tech','list')).can_edit,true);
      assert.equal((await call('admin','list')).can_edit,true);
    });
    let imported, orphan;
    const data=batch([row('sheet:2','member@example.test','Original member'),row('sheet:3','old-email@example.test','Unlinked member')]);
    await t.test('preview has no writes; import links one confirmed email and retains unmatched rows',async()=>{
      const preview=await call('tech','preview_import',data);
      assert.deepEqual(preview.outcomes.map(r=>r.match),['linked','unlinked']);
      assert.equal(await scalar('SELECT count(*)::integer FROM team_registry_fields'),0);
      assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry'),0);
      const result=await call('tech','import',data);
      imported=result.outcomes[0].record_id;orphan=result.outcomes[1].record_id;
      assert.equal(await scalar('SELECT user_id FROM team_member_registry WHERE id=$1',[imported]),ids.member);
      assert.equal(await scalar('SELECT user_id FROM team_member_registry WHERE id=$1',[orphan]),null);
      assert.equal(await scalar('SELECT full_name FROM profiles WHERE id=$1',[ids.member]),'Google member');
    });
    await t.test('reimport is idempotent and preserves existing values, reporting conflicts',async()=>{
      const changed=structuredClone(data);changed.rows[0].data.full_name='Changed spreadsheet name';changed.rows[0].data.phone='0012345';
      const result=await call('tech','import',changed);
      assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry'),2);
      assert.ok(result.outcomes[0].conflicting_fields.includes('full_name'));
      const packet=await call('tech','read',{id:imported});
      assert.equal(packet.record.data.full_name,'Original member');assert.equal(packet.record.data.phone,'0012345');
    });
    await t.test('multiple accounts and shared emails between rows stay unlinked',async()=>{
      const rows=[row('ambiguous:1',null,'Ambiguous'),row('shared:1','trainee@example.test','First'),row('shared:2','trainee@example.test','Second')];
      rows[0].emails=['member@example.test','other@example.test'];
      const packet=await call('admin','import',batch(rows));
      assert.deepEqual(packet.outcomes.map(r=>r.match),['ambiguous','ambiguous','ambiguous']);
      for(const r of packet.outcomes)assert.equal((await call('admin','read',{id:r.record_id})).record.user_id,null);
    });
    await t.test('own fill exposes only own permitted fields, cannot change populated or administrative fields',async()=>{
      await call('admin','activate',{enabled:true});
      const own=await call('member','own_status');
      assert.equal(own.record.id,imported);assert.equal(own.record.data.private_notes,undefined);
      assert.ok(own.fields.every(f=>f.self_fill));
      for(const change of [{full_name:'overwrite'},{private_notes:'steal'}])await denied(()=>call('member','own_fill',{revision:own.record.revision,data:change}));
      await denied(()=>call('manager','own_status'));await denied(()=>call('student','own_status'));
      const other=await call('other','own_status');assert.equal(other.required,true);assert.notEqual(other.record.id,imported);
      const saved=await call('other','own_fill',{revision:other.record.revision,data:{full_name:'Own name',phone:'0000987'},user_id:ids.member});
      assert.equal(saved.required,false);assert.equal(saved.record.data.full_name,'Own name');
      assert.equal((await call('member','own_status')).record.data.full_name,'Original member');
      await assert.rejects(()=>call('other','own_fill',{revision:other.record.revision,data:{phone:'overwrite'}}),/REGISTRY_STALE_RECORD/);
    });
    await t.test('technician edits require current revision and do not change identities',async()=>{
      const current=(await call('tech','read',{id:imported})).record;
      await call('tech','update',{id:imported,revision:current.revision,data:{private_notes:'Only staff'}});
      await assert.rejects(()=>call('tech','update',{id:imported,revision:current.revision,data:{private_notes:'Stale'}}),/REGISTRY_STALE_RECORD/);
      assert.equal((await call('member','own_status')).record.data.private_notes,undefined);
    });
    await t.test('manual link and unlink preserve records and are never reversed by reimport',async()=>{
      let current=(await call('tech','read',{id:orphan})).record;
      const linked=await call('tech','link',{id:orphan,revision:current.revision,user_id:ids.trainee});
      assert.equal(linked.record.user_id,ids.trainee);
      await denied(()=>call('trainee','read',{id:orphan}));
      const unlinked=await call('tech','link',{id:orphan,revision:linked.record.revision,user_id:null});
      const changed=structuredClone(data);changed.rows[1].emails=['trainee@example.test'];
      await call('tech','import',changed);
      assert.equal((await call('tech','read',{id:orphan})).record.user_id,null);
      assert.ok(unlinked.record.revision>current.revision);
    });
    await t.test('linking to a user with a personal record requires reviewed merge; preserves both histories',async()=>{
      const target=(await call('other','own_status')).record;
      const source=(await call('tech','read',{id:orphan})).record;
      await assert.rejects(()=>call('tech','link',{id:orphan,revision:source.revision,user_id:ids.other}),/REGISTRY_MERGE_REVIEW_REQUIRED/);
      const result=await call('tech','link',{id:orphan,revision:source.revision,user_id:ids.other,confirm_merge:true,target_revision:target.revision});
      assert.equal(result.record.id,target.id);assert.equal(result.record.data.full_name,'Own name');assert.equal(result.record.data.private_notes,'PRIVATE_TEST_NOTE');
      assert.equal(await scalar('SELECT merged_into FROM team_member_registry WHERE id=$1',[orphan]),target.id);
      assert.equal(await scalar('SELECT record_id FROM team_registry_sources WHERE source_key=$1',['sheet:3']),target.id);
      const list=await call('manager','list');assert.ok(list.items.every(r=>r.id!==orphan));
      assert.equal((await call('other','own_status')).record.data.private_notes,undefined);
      await assert.rejects(()=>call('tech','link',{id:orphan,revision:source.revision,user_id:null}),/REGISTRY_RECORD_MERGED/);
    });
    await t.test('unknown actions, malformed data and mutable field contracts fail closed',async()=>{
      await assert.rejects(()=>call('tech','delete',{id:imported}),/REGISTRY_INVALID_ACTION/);
      const altered=structuredClone(data);altered.fields[2].self_fill=true;
      await assert.rejects(()=>call('tech','import',altered),/REGISTRY_EXISTING_FIELD_CONTRACT_CHANGED/);
      const bad=structuredClone(data);bad.rows[0].data.access_level='technician';
      await assert.rejects(()=>call('tech','import',bad),/REGISTRY_INVALID_FIELD/);
      assert.equal(await scalar('SELECT access_level FROM portal_user_access WHERE user_id=$1',[ids.other]),'member');
      assert.ok(await scalar('SELECT count(*)>0 FROM team_registry_audit'));
    });
  } finally {await db.close();}
});

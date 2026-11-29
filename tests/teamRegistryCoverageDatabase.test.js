import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('member coverage, legacy administrator, lifecycle and four independent membership statuses',async t=>{
 const db=new PGlite();const id=n=>`30000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const actor={admin:id(1),tech:id(2),member:id(3),trainee:id(4),leader:id(5),manager:id(6),student:id(7),pending:id(8),legacy:id(9),external:id(10)};
 const scalar=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
 async function call(who,action,data={}){await db.exec('SET ROLE authenticated');try{await db.query("SELECT set_config('test.actor',$1,false)",[actor[who]]);return await scalar('SELECT public.team_registry($1,$2::jsonb)',[action,JSON.stringify(data)]);}finally{await db.exec('RESET ROLE');}}
 const denied=fn=>assert.rejects(fn,e=>e.code==='42501');
 async function person(n,name,level,status='approved',internal=true){
  await db.query('INSERT INTO auth.users VALUES($1,$2,now())',[id(n),name==='admin'?'teraroboticstl@gmail.com':name+'@example.test']);
  await db.query('INSERT INTO profiles VALUES($1,$2,$3,$4,$5)',[id(n),name,status,['admin','tech','leader','manager'].includes(name)?'admin':'aluno',['admin','tech','leader','manager'].includes(name)?'admin':'user']);
  await db.query('INSERT INTO portal_user_access VALUES($1,$2,$3)',[id(n),level,internal]);
 }
 try{
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('test.actor',true),'')::uuid$$;
   CREATE TABLE auth.users(id uuid PRIMARY KEY,email text UNIQUE,email_confirmed_at timestamptz);
   CREATE TABLE profiles(id uuid PRIMARY KEY,full_name text,status text,role text,member_role text);
   CREATE TABLE portal_user_access(user_id uuid PRIMARY KEY,access_level text,portal_internal boolean);
   CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM profiles WHERE id=auth.uid() AND status='approved' AND role='admin')$$;
   CREATE FUNCTION public.portal_management_assigned() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM portal_user_access WHERE user_id=auth.uid() AND access_level='management_readonly')$$;
   CREATE FUNCTION public.portal_management_reader() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.portal_management_assigned() AND EXISTS(SELECT 1 FROM profiles WHERE id=auth.uid() AND status='approved')$$;
   CREATE FUNCTION public.portal_access_level() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT CASE WHEN public.portal_management_assigned() THEN 'management_readonly' WHEN public.is_admin() THEN CASE WHEN (SELECT access_level FROM portal_user_access WHERE user_id=auth.uid())='technician' THEN 'technician' ELSE 'leader' END ELSE (SELECT access_level FROM portal_user_access WHERE user_id=auth.uid()) END$$;`);
  await person(1,'admin',null,'approved',false);await person(2,'tech','technician');await person(3,'member','member');await person(4,'trainee','trainee');await person(5,'leader','leader');await person(6,'manager','management_readonly');await person(7,'student','student','approved',false);await person(8,'pending','trainee','pending');await person(9,'legacy',null);await person(10,'external',null,'approved',false);
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261129_private_team_registry.sql',import.meta.url),'utf8'));
  await db.query("INSERT INTO team_registry_fields(key,label,kind,self_fill,required) VALUES('full_name','Nome','text',true,true),('phone','Telefone','text',true,false)");
  const imported=await scalar("INSERT INTO team_member_registry(user_id,data) VALUES($1,'{\"full_name\":\"Imported preserved\",\"phone\":\"00123\"}') RETURNING id",[actor.member]);
  const orphan=await scalar("INSERT INTO team_member_registry(data) VALUES('{\"full_name\":\"Historical unlinked\"}') RETURNING id");
  await db.query("INSERT INTO team_registry_sources VALUES('synthetic:1',$1,now()),('synthetic:2',$2,now())",[imported,orphan]);
  assert.equal(await scalar('SELECT team_registry_is_member($1)',[actor.admin]),false,'reproduces the NULL-level administrator bug');
  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261129_team_registry_member_coverage.sql',import.meta.url),'utf8'));

  await db.exec(await fs.readFile(new URL('../supabase/migrations/20261129_team_registry_official_identity.sql',import.meta.url),'utf8'));
  await t.test('backfill includes all approved team accounts and excludes students/management; imports stay unchanged',async()=>{
   for(const who of ['admin','tech','member','trainee','leader','legacy']) assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry WHERE user_id=$1',[actor[who]]),1,who);
   for(const who of ['manager','student','pending','external']) assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry WHERE user_id=$1',[actor[who]]),0,who);
   assert.equal(await scalar('SELECT count(*)::integer FROM auth.users'),10);
   assert.equal((await call('tech','read',{id:imported})).record.data.full_name,'Imported preserved');
   assert.equal((await call('tech','read',{id:orphan})).record.user_id,null);
   const packet=await call('tech','list');assert.deepEqual(packet.counts,{total:7,linked:6,unlinked:1,imported:2});
  });
  await t.test('approved profiles and subsequent level assignments provision without login; repeated updates do not duplicate',async()=>{
   await person(11,'new-pending','trainee','pending');
   assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry WHERE user_id=$1',[id(11)]),0);
   await db.query("UPDATE profiles SET status='approved' WHERE id=$1",[id(11)]);
   assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry WHERE user_id=$1',[id(11)]),1);
   await db.query("UPDATE profiles SET full_name='Changed external profile' WHERE id=$1",[actor.member]);
   assert.equal((await call('tech','read',{id:imported})).record.data.full_name,'Imported preserved');
   await db.query("UPDATE portal_user_access SET access_level='member',portal_internal=true WHERE user_id=$1",[actor.external]);
   assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry WHERE user_id=$1',[actor.external]),1);
   for(let n=0;n<3;n++)await db.query("UPDATE portal_user_access SET access_level=access_level WHERE user_id=$1",[actor.external]);
   assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry WHERE user_id=$1',[actor.external]),1);
  });
  await t.test('all four statuses are editable only by authorized staff and never change access levels',async()=>{
   for(const status of ['active','former','mentor','visitor']){
    const record=(await call('admin','read',{id:imported})).record;
    const result=await call('admin','update',{id:imported,revision:record.revision,data:{},membership_status:status});
    assert.equal(result.record.membership_status,status);
    assert.equal((await call('manager','read',{id:imported})).record.membership_status,status);
    assert.equal(await scalar('SELECT access_level FROM portal_user_access WHERE user_id=$1',[actor.member]),'member');
   }
   const record=(await call('tech','read',{id:imported})).record;
   for(const who of ['manager','member','trainee','leader','student'])await denied(()=>call(who,'update',{id:imported,revision:record.revision,data:{},membership_status:'active'}));
   await assert.rejects(()=>call('tech','update',{id:imported,revision:record.revision,data:{},membership_status:'admin'}),/REGISTRY_INVALID_MEMBERSHIP_STATUS/);
   await assert.rejects(()=>call('tech','update',{id:imported,revision:record.revision-1,data:{full_name:'stale'},membership_status:'active'}),/REGISTRY_STALE_RECORD/);
   assert.equal((await call('tech','read',{id:imported})).record.data.full_name,'Imported preserved');
  });
  await t.test('legacy administrator can check own completion; members cannot set their membership status',async()=>{
   await call('admin','activate',{enabled:true});
   assert.equal((await call('admin','own_status')).actor,actor.admin);
   const own=await call('trainee','own_status');
   await call('trainee','own_fill',{revision:own.record.revision,data:{phone:'001234'},membership_status:'mentor'});
   assert.equal(await scalar('SELECT membership_status FROM team_member_registry WHERE user_id=$1',[actor.trainee]),'active');
   assert.equal((await call('trainee','own_status')).record.membership_status,undefined);
   await denied(()=>call('student','own_status'));await denied(()=>call('manager','own_status'));
  });
  await t.test('approval removal preserves historical records and revokes personal access',async()=>{
   await db.query("UPDATE profiles SET status='rejected' WHERE id=$1",[actor.trainee]);
   assert.equal(await scalar('SELECT count(*)::integer FROM team_member_registry WHERE user_id=$1',[actor.trainee]),1);
   await denied(()=>call('trainee','own_status'));
  });
  await t.test('private provisioning/helpers and the legacy RPC are not callable directly',async()=>{
   await db.exec('SET ROLE authenticated');
   try{
    await denied(()=>db.query('SELECT team_registry_ensure_member($1)',[actor.member]));
    await denied(()=>db.query('SELECT team_registry_is_member($1)',[actor.member]));
    await denied(()=>db.query("SELECT team_registry_before_member_coverage('list','{}')"));
    await denied(()=>db.query('SELECT * FROM team_member_registry'));
   }finally{await db.exec('RESET ROLE');}
  });
  await t.test('more than fifty members remain discoverable on subsequent pages',async()=>{
   for(let n=20;n<75;n++)await person(n,'synthetic-'+n,'member');
   const page=await call('tech','list');assert.equal(page.items.length,50);assert.equal(page.has_more,true);
   const next=await call('tech','list',{after:page.next_cursor});assert.equal(next.has_more,false);
   assert.equal(new Set([...page.items,...next.items].map(r=>r.id)).size,page.counts.total);
   assert.ok(page.items.every(r=>['active','former','mentor','visitor'].includes(r.membership_status)));
  });
  await t.test('official identity enforces writer scope, revision, public field projection and removal',async()=>{
   let record=(await call('tech','read',{id:imported})).record;
   for(const who of ['manager','member','trainee','leader','student'])await denied(()=>call(who,'update',{id:imported,revision:record.revision,data:{},official_photo_url:'/api/media/synthetic_photo_123'}));
   await assert.rejects(()=>call('tech','update',{id:imported,revision:record.revision,data:{},official_photo_url:'javascript:alert(1)'}),/REGISTRY_INVALID_PHOTO/);
   await assert.rejects(()=>call('tech','update',{id:imported,revision:record.revision-1,data:{},official_photo_url:'/api/media/synthetic_photo_123'}),/REGISTRY_STALE_RECORD/);
   record=(await call('tech','update',{id:imported,revision:record.revision,data:{full_name:'Official name'},official_photo_url:'/api/media/synthetic_photo_123'})).record;
   await db.exec('SET ROLE anon');
   try{
    const gallery=await scalar('SELECT team_member_gallery()');
    assert.equal(gallery.length,1);assert.equal(gallery[0].full_name,'Official name');
    assert.deepEqual(Object.keys(gallery[0]).sort(),['id','full_name','official_photo_url','membership_status'].sort());
    await denied(()=>db.query('SELECT * FROM team_member_registry'));
    await denied(()=>db.query('SELECT team_member_identities($1)',[[actor.member]]));
   }finally{await db.exec('RESET ROLE');}
   await db.exec('SET ROLE authenticated');
   try{
    await db.query("SELECT set_config('test.actor',$1,false)",[actor.student]);
    const identities=await scalar('SELECT team_member_identities($1)',[[actor.member]]);
    assert.equal(identities[0].registry_name,'Official name');assert.equal(identities[0].registry_linked,true);
    assert.equal(JSON.stringify(identities).includes('phone'),false);
    await denied(()=>db.query("SELECT team_registry_before_official_identity('list','{}')"));
   }finally{await db.exec('RESET ROLE');}
   await call('tech','update',{id:imported,revision:record.revision,data:{},official_photo_url:null});
   assert.deepEqual(await scalar('SELECT team_member_gallery()'),[]);
  });
 }finally{await db.close();}
});

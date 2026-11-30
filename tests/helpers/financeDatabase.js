import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
export async function financeDatabase(){
 const db=new PGlite();const id=n=>`40000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;GRANT USAGE ON SCHEMA auth,public TO anon,authenticated;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('test.actor',true),'')::uuid$$;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
 CREATE TABLE public.profiles(id uuid PRIMARY KEY,status text,role text,access_level text);
 CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM profiles WHERE id=auth.uid() AND role='admin' AND status='approved')$$;
 CREATE FUNCTION public.portal_access_level() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT access_level FROM profiles WHERE id=auth.uid()$$;
 CREATE FUNCTION public.portal_management_reader() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce(public.portal_access_level()='management_readonly',false)$$;`);
 for(const [n,level,role,status,email,confirmed] of [[1,'leader','admin','approved','teraroboticstl@gmail.com',true],[2,'technician','user','approved','tech@example.test',true],[3,'leader','admin','approved','leader@example.test',true],[4,'member','user','approved','member@example.test',true],[5,'management_readonly','admin','approved','management@example.test',true],[6,'student','user','approved','student@example.test',true],[7,'technician','admin','pending','pending@example.test',true],[8,'leader','admin','approved','nathannovaes16@gmail.com',true],[9,'leader','user','approved','teraroboticstl@gmail.com',true],[10,'technician','admin','approved','unverified@example.test',false]]){
  await db.query('INSERT INTO auth.users VALUES($1,$2,$3)',[id(n),email,confirmed?'2026-01-01':null]);await db.query('INSERT INTO profiles VALUES($1,$2,$3,$4)',[id(n),status,role,level]);
 }
 await db.exec(await fs.readFile(new URL('../../supabase/migrations/20261130_private_finance.sql',import.meta.url),'utf8'));
 const scalar=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
 async function call(n,action,data={}){
  await db.exec('SET ROLE authenticated');
  try{await db.query("SELECT set_config('test.actor',$1,false)",[id(n)]);return await scalar('SELECT portal_finance($1,$2)',[action,JSON.stringify(data)]);}
  finally{await db.exec('RESET ROLE');}
 }
 return {db,id,scalar,call};
}

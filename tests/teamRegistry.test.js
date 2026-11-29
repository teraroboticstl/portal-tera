import test from 'node:test';
import assert from 'node:assert/strict';
import { canShowTeamRegistry, isMissingRegistryValue, registryEmails, validateRegistryImport } from '../src/lib/teamRegistry.js';
import { createTeamRegistryClient } from '../src/api/teamRegistryClient.js';

const payload = () => ({version:1,fields:[{key:'full_name',label:'Nome completo',kind:'text',self_fill:true,required:true}],rows:[{source_key:'synthetic-sheet:2',emails:['member@example.test'],data:{full_name:'Synthetic Member'}}]});

test('registry hints do not expose navigation to leaders, students, trainees or unapproved technicians', () => {
  for(const level of ['public','student','trainee','member','leader']) assert.equal(canShowTeamRegistry({status:'approved',access_level:level,email:'other@example.test'}),false);
  for(const level of ['technician','management_readonly']) assert.equal(canShowTeamRegistry({status:'approved',access_level:level}),true);
  assert.equal(canShowTeamRegistry({status:'pending',access_level:'technician'}),false);
  assert.equal(canShowTeamRegistry({status:'approved',email:'TERAROBOTICSTL@gmail.com'}),true);
  assert.equal(canShowTeamRegistry({status:'approved',email:'teraroboticstls@gmail.com'}),false);
});

test('email normalization preserves email identity, deduplicates and never matches display names', () => {
  assert.deepEqual(registryEmails(' A.Name+tag@Example.test ; other@example.test\nA.Name+tag@example.test'),['a.name+tag@example.test','other@example.test']);
  assert.deepEqual(registryEmails('A person / invalid@'),[]);
  assert.equal(isMissingRegistryValue(0),false);assert.equal(isMissingRegistryValue(false),false);
  assert.equal(isMissingRegistryValue('  '),true);
});

test('import rejects duplicate identities, unmapped columns, invalid email and oversized data', () => {
  assert.equal(validateRegistryImport(payload()).rows.length,1);
  for(const change of [p=>p.rows.push({...p.rows[0]}),p=>p.fields.push({...p.fields[0]}),p=>p.rows[0].data.level='technician',
    p=>p.rows[0].emails=['Display Name'],p=>p.rows[0].data.full_name='x'.repeat(4001),p=>p.fields[0].key='__proto__',
    p=>{p.fields[0].self_fill=false;p.fields[0].required=true;},p=>p.rows[0].data.full_name={nested:'not text'}]) {
    const p=payload();change(p);assert.throws(()=>validateRegistryImport(p));
  }
});

test('RPC client binds every read/mutation to the same authenticated identity and action', async () => {
  let actor='one',swap=false,fail=false,wrongAction=false;
  const calls=[];
  const api=createTeamRegistryClient({auth:{getUser:async()=>({data:{user:{id:actor}}})},rpc:async(name,args)=>{
    calls.push({name,args});if(swap)actor='two';return {data:{actor:'one',action:wrongAction?'read':args.p_action,can_read:true,can_edit:true},error:fail?{message:'PRIVATE PROVIDER DETAIL'}:null};
  }});
  await api.preview('one',payload());assert.equal(calls[0].name,'team_registry');assert.equal(calls[0].args.p_action,'preview_import');
  wrongAction=true;await assert.rejects(api.list('one'),/Não foi possível confirmar/);wrongAction=false;
  fail=true;await assert.rejects(api.list('one'),e=>!e.message.includes('PRIVATE'));fail=false;
  swap=true;await assert.rejects(api.update('one',{}));
  const count=calls.length;await assert.rejects(api.read('one','record'));assert.equal(calls.length,count);
});

test('missing additive migration is recognized without weakening existing route protection', async () => {
  const api=createTeamRegistryClient({auth:{getUser:async()=>({data:{user:{id:'one'}}})},rpc:async()=>({error:{code:'PGRST202'}})});
  await assert.rejects(api.status('one'),e=>e.code==='NOT_INSTALLED');
});

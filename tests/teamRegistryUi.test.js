import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transform } from 'sucrase';
import { createTeamRegistryClient } from '../src/api/teamRegistryClient.js';
import * as helpers from '../src/lib/teamRegistry.js';

const Button=({children,...props})=>React.createElement('button',props,children);
function load(file,mocks) {
  const module={exports:{}};
  vm.runInNewContext(transform(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{transforms:['jsx','imports']}).code,
    {module,exports:module.exports,require(name){assert.ok(name in mocks,name);return mocks[name];}});
  return module.exports;
}
const fields=[{key:'full_name',label:'Nome completo',kind:'text',self_fill:true,required:true},{key:'private_notes',label:'Notas técnicas',kind:'textarea',self_fill:false,required:false}];
const record={id:'synthetic',user_id:null,revision:1,data:{full_name:'<script>escape me</script>',private_notes:'STAFF_ONLY'},emails:['fake@example.test']};
const Container=({children})=>React.createElement('div',null,children);
const Dialog=({open,children})=>open?React.createElement('section',null,children):null;
const baseMocks={react:React,'@tanstack/react-query':{},'@/api/supabaseClient':{supabase:{}},'@/api/teamRegistryClient':{createTeamRegistryClient},'@/lib/teamRegistry':helpers,'@/components/ui/button':{Button},'@/components/ui/dialog':{Dialog,DialogContent:Container,DialogTitle:Container,DialogDescription:Container}};

baseMocks['@/api/googleDriveClient']={uploadToGoogleDrive:()=>{throw Error('Unexpected upload');}};
test('management detail has no form, writer, import or linking controls; content is escaped',()=>{
  const {RegistryDetail}=load('src/components/admin/TeamMemberRegistry.jsx',baseMocks);
  const props={user:{id:'manager'},packet:{can_edit:false,record,fields,audit:[]},onChanged:()=>{},onClose:()=>{}};
  const html=renderToStaticMarkup(React.createElement(RegistryDetail,props));
  assert.match(html,/STAFF_ONLY/);assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/<script|<form|type="file"|Salvar ficha|Buscar usuários|Desvincular|Confirmar vínculo/);
  const writer=renderToStaticMarkup(React.createElement(RegistryDetail,{...props,packet:{...props.packet,can_edit:true}}));
  assert.match(writer,/Salvar ficha/);assert.match(writer,/Buscar usuários/);
  for(const label of ['Ativo','Ex Membro','Mentor','Convidado'])assert.ok(writer.includes(label),label);
  assert.doesNotMatch(html,/<select/);
});

test('editing does not poll or remount on window focus while background listing can refresh',()=>{
  const options=[];
  const {default:Registry}=load('src/components/admin/TeamMemberRegistry.jsx',{...baseMocks,'@tanstack/react-query':{useQuery:o=>{options.push(o);return {};},useQueryClient:()=>({})}});
  renderToStaticMarkup(React.createElement(Registry,{user:{id:'tech',access_level:'technician'}}));
  const editor=options.find(o=>o.queryKey[0]==='team-registry-detail');
  assert.equal(editor.refetchInterval,false);assert.equal(editor.refetchOnWindowFocus,false);assert.equal(editor.refetchOnReconnect,false);
  assert.equal(options.find(o=>o.queryKey[0]==='team-registry').refetchInterval,30000);
});

test('registry list hides data for another identity or an unauthorized refresh',()=>{
  let query={data:{actor:'manager',can_read:true,can_edit:false,fields,items:[{...record,display_name:'DO_NOT_LEAK',missing:0}],has_more:false}};
  const {default:Registry}=load('src/components/admin/TeamMemberRegistry.jsx',{...baseMocks,'@tanstack/react-query':{useQuery:()=>query,useQueryClient:()=>({})}});
  const render=()=>renderToStaticMarkup(React.createElement(Registry,{user:{id:'manager'}}));
  assert.match(render(),/DO_NOT_LEAK/);assert.doesNotMatch(render(),/type="file"|Confirmar importação|Solicitar preenchimento/);
  query={...query,data:{...query.data,actor:'other'}};assert.doesNotMatch(render(),/DO_NOT_LEAK/);
  query={...query,isError:true,error:{message:'Denied'}};assert.doesNotMatch(render(),/DO_NOT_LEAK/);
});

test('personal prompt cannot mount for public, student or management; only missing own fields render',()=>{
  let user={id:'member',access_level:'member',status:'approved'};
  let packet={actor:'member',required:true,fields,record:{id:'synthetic',revision:1,data:{}}};
  const RegistryFields=({fields:shown})=>React.createElement('div',null,shown.map(f=>React.createElement('p',{key:f.key},f.label)));
  const Dialog=({open,children})=>open?React.createElement('section',null,children):null;
  const element=({children})=>React.createElement('div',null,children);
  const {default:Gate}=load('src/components/internal/TeamRegistryCompletion.jsx',{...baseMocks,
    '@/lib/AuthContext':{useAuth:()=>({user,isAuthenticated:!!user,isLoadingAuth:false})},
    '@tanstack/react-query':{useQuery:()=>({data:packet}),useQueryClient:()=>({})},
    '@/components/admin/TeamMemberRegistry':{RegistryFields},
    '@/components/ui/dialog':{Dialog,DialogContent:element,DialogTitle:element,DialogDescription:element}});
  const render=()=>renderToStaticMarkup(React.createElement(Gate,null,React.createElement('p',null,'Existing portal')));
  assert.match(render(),/Complete seu cadastro/);assert.match(render(),/Nome completo/);assert.doesNotMatch(render(),/Notas técnicas/);
  packet={...packet,record:{...packet.record,data:{full_name:'already present'}}};assert.doesNotMatch(render(),/Nome completo/);
  for(const level of ['student','management_readonly','public']){user={...user,access_level:level};assert.doesNotMatch(render(),/Complete seu cadastro/);assert.match(render(),/Existing portal/);}
  user=null;assert.doesNotMatch(render(),/Complete seu cadastro/);
});

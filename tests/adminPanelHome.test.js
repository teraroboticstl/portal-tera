import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transform} from 'sucrase';
import * as access from '../src/lib/adminPanelAccess.js';
import {canShowFinance} from '../src/lib/finance.js';
import {canShowTeamRegistry} from '../src/lib/teamRegistry.js';

const technician={id:'tech',status:'approved',role:'admin',access_level:'technician'};
function load(path,mocks,extra={}){const module={exports:{}};vm.runInNewContext(transform(fs.readFileSync(new URL(path,import.meta.url),'utf8'),{transforms:['jsx','imports']}).code,{module,exports:module.exports,require:n=>{assert.ok(n in mocks,n);return mocks[n];},URLSearchParams,...extra});return module.exports;}
const Icon=()=>React.createElement('svg');const icons=new Proxy({},{get:()=>Icon});
test('panel access mirrors existing scopes, and query-free entry always goes home',()=>{
 for(const level of ['student','trainee','member','leader']){const user={status:'approved',access_level:level};assert.equal(access.canEnterAdminPanel(user),false);for(const [key] of access.ADMIN_PANELS)assert.equal(access.adminPanelAccess(user,key),'denied');}
 const leader={status:'approved',role:'admin',access_level:'leader'};
 assert.equal(access.adminPanelAccess(leader,'finance'),'denied');assert.equal(access.adminPanelAccess(leader,'member_registry'),'denied');assert.equal(access.adminPanelAccess(leader,'users'),'edit');assert.equal(access.adminPanelAccess(leader,'pdis'),'read');
 assert.equal(access.adminPanelAccess(technician,'finance'),'edit');assert.equal(access.adminPanelAccess(technician,'member_registry'),'edit');
 const techOnly={...technician,role:'user'};assert.equal(access.adminPanelAccess(techOnly,'finance'),'edit');assert.equal(access.adminPanelAccess(techOnly,'users'),'denied');assert.equal(access.adminPanelAccess(techOnly,'member_registry'),'denied');
 const manager={status:'approved',role:'admin',access_level:'management_readonly'};
 assert.equal(access.adminPanelAccess(manager,'finance'),'read');assert.equal(access.adminPanelAccess(manager,'management_readonly'),'read');assert.equal(access.adminPanelAccess(manager,'member_registry'),'read');for(const key of ['users','google_drive'])assert.equal(access.adminPanelAccess(manager,key),'denied');
 assert.equal(access.adminPanelAccess({...manager,status:'pending'},'member_registry'),'denied');
 assert.equal(access.requestedAdminPanel(''),'home');assert.equal(access.requestedAdminPanel('?tab=unknown'),'home');assert.equal(access.requestedAdminPanel('?tab=finance'),'finance');assert.equal(access.requestedAdminPanel('?tab=fll_audios'),'fll_simulators');
});
test('home shows every panel with explicit edit, neutral read and disabled denied states, without mounting subpanels',()=>{
 const {default:Home}=load('../src/components/admin/AdminPanelHome.jsx',{react:React,'lucide-react':icons,'@/lib/adminPanelAccess':access});
 const html=renderToStaticMarkup(React.createElement(Home,{user:{status:'approved',role:'admin',access_level:'leader'},onSelect:()=>{}}));
 assert.equal((html.match(/<button/g)||[]).length,access.ADMIN_PANELS.length);assert.match(html,/Financeiro — Sem acesso"[^>]*|disabled=""[^>]*aria-label="Financeiro — Sem acesso/);
 assert.match(html,/Todos os PDIs — Somente leitura/);assert.match(html,/Usuários — Consultar e editar/);assert.doesNotMatch(html,/<aside|<form|tablist/);
});
test('AdminPanel mounts home by default and keeps direct links and unauthorized panels isolated',()=>{
 function render(user,search=''){
  let hooks=0,tab;const mounted=[];const Box=({children})=>React.createElement('div',null,children);
  const mockedReact={...React,useState:()=>[hooks++===0?user:false,()=>{}]};
  const mocks={react:mockedReact,'@/api/base44Client':{base44:{}},'react-router-dom':{useNavigate:()=>()=>{},useLocation:()=>({search}),Link:Box},'@/utils':{createPageUrl:x=>'/'+x},'lucide-react':icons,'@/components/ui/button':{Button:Box},'@/components/ui/tabs':{Tabs:({value,children})=>{tab=value;return children;},TabsContent:({value,children})=>value===tab?children:null},'@/components/common/LoadingSpinner':Box,'@/lib/teamRegistry':{canShowTeamRegistry},'@/lib/finance':{canShowFinance},'@/lib/adminPanelAccess':access};
  for(const name of ['UsersManagement','TournamentSettings','RobotsManagement','SponsorsManagement','ProductsManagement','SeasonCloseManagement','GoogleDriveTestManagement','FllSimulatorsManagement','PageVisibilityManagement','TeamMemberRegistry','FinanceManagement','AdminSidebar','AdminPanelHome'])mocks['@/components/admin/'+name]={__esModule:true,default:()=>{mounted.push(name);return React.createElement('p',null,name);}};
  mocks['@/components/internal/MemberPdis']={__esModule:true,default:()=>{mounted.push('MemberPdis');return null;}};mocks['@/components/internal/ManagementReadOnly']={ManagementRecords:()=>{mounted.push('ManagementRecords');return null;}};
  const Panel=load('../src/pages/AdminPanel.jsx',mocks).default;renderToStaticMarkup(React.createElement(Panel));return mounted;
 }
 assert.deepEqual(render(technician),['AdminPanelHome']);assert.deepEqual(render(technician,'?tab=finance'),['AdminSidebar','FinanceManagement']);
 assert.deepEqual(render({...technician,role:'user'},'?tab=users'),['AdminPanelHome']);
 assert.deepEqual(render({status:'approved',role:'admin',access_level:'management_readonly'},'?tab=users'),['AdminPanelHome']);
 assert.deepEqual(render({status:'approved',role:'admin',access_level:'management_readonly'},'?tab=management_readonly'),['AdminSidebar','ManagementRecords']);
});

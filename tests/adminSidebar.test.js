import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transform} from 'sucrase';
import {canShowTeamRegistry} from '../src/lib/teamRegistry.js';
import {canShowFinance} from '../src/lib/finance.js';
import * as adminAccess from '../src/lib/adminPanelAccess.js';

function load(mobile=false){
 const icon=()=>React.createElement('svg');const icons=Object.fromEntries(['Users','Clock','Heart','Cpu','Archive','Package','HardDrive','Bot','Eye','GraduationCap','ClipboardList','ContactRound','Menu'].map(n=>[n,icon]));
 const Box=({children})=>React.createElement('div',null,children);
 const mocks={react:React,'lucide-react':{...icons,LayoutDashboard:icon},'@/lib/teamRegistry':{canShowTeamRegistry},'@/lib/finance':{canShowFinance},'@/lib/adminPanelAccess':adminAccess,'./AdminPanelHome':{PANEL_ICONS:Object.fromEntries(adminAccess.ADMIN_PANELS.map(([key])=>[key,icon])),PANEL_ACCESS_LABELS:{edit:'Consultar e editar',read:'Somente leitura',denied:'Sem acesso'}},
  '@/components/ui/tabs':{TabsList:({children,...props})=>React.createElement('div',{...props,role:'tablist'},children),TabsTrigger:({children,value,...props})=>React.createElement('button',{...props,role:'tab','data-value':value},children)},
  '@/components/ui/button':{Button:Box},'@/components/ui/sheet':{Sheet:Box,SheetTrigger:Box,SheetContent:({children,side})=>React.createElement('div',{'data-side':side},children),SheetHeader:Box,SheetTitle:Box,SheetDescription:Box}};
 const mod={exports:{}};vm.runInNewContext(transform(fs.readFileSync(new URL('../src/components/admin/AdminSidebar.jsx',import.meta.url),'utf8'),{transforms:['jsx','imports']}).code,{module:mod,exports:mod.exports,window:{matchMedia:()=>({matches:mobile})},require:name=>mocks[name]});return mod.exports;
}
test('desktop sidebar preserves all panels and restricts the private registry to the existing scopes',()=>{
 const {default:Sidebar}=load();const render=user=>renderToStaticMarkup(React.createElement(Sidebar,{user}));
 const html=render({status:'approved',access_level:'technician'});
 assert.match(html,/<aside/);assert.match(html,/flex-col/);assert.doesNotMatch(html,/overflow-x-auto|Menu do painel/);
 for(const label of ['Todos os PDIs','Gestão-leitura','Cadastro dos membros','Visibilidade de Páginas','Usuários','Torneio','Robôs','Patrocinadores','Produtos','Simuladores FLL','Cursos','Encerrar Temporada','Google Drive'])assert.ok(html.includes(label),label);
 assert.equal((html.match(/role="tablist"/g)||[]).length,1);
 assert.match(render({status:'approved',access_level:'leader',email:'other@example.test'}),/disabled=""[^>]*>.*?Cadastro dos membros/s);
 assert.match(html,/Financeiro/);
 assert.match(render({status:'approved',access_level:'leader',email:'other@example.test'}),/disabled=""[^>]*>.*?Financeiro/s);
 assert.match(render({status:'approved',access_level:'management_readonly',email:'teraroboticstl@gmail.com'}),/disabled=""[^>]*>.*?Financeiro/s);
 assert.match(render({status:'approved',access_level:'leader',email:'teraroboticstl@gmail.com'}),/Cadastro dos membros/);
});
test('mobile offers a left drawer and mounts a single navigation list',()=>{
 const {default:Sidebar}=load(true);const html=renderToStaticMarkup(React.createElement(Sidebar,{user:{status:'approved',access_level:'technician'}}));
 assert.match(html,/Menu do painel/);assert.match(html,/data-side="left"/);assert.equal((html.match(/role="tablist"/g)||[]).length,1);assert.doesNotMatch(html,/<aside/);
});

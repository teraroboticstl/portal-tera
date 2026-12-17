import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transform} from 'sucrase';
import * as finance from '../src/lib/finance.js';
import * as costCenters from '../src/lib/financeCostCenters.js';

function load(query){
 const requests=[];const module={exports:{}};
 const Box=({children,...props})=>React.createElement('div',props,children);
 const mocks={react:React,'@tanstack/react-query':{useQuery:options=>{requests.push(options);return query;},useQueryClient:()=>({})},
  '@/api/supabaseClient':{supabase:{}},'@/api/financeClient':{createFinanceClient:()=>()=>{throw Error('UNEXPECTED_REQUEST');}},
  '@/api/googleDriveClient':{uploadToGoogleDrive:()=>{throw Error('UNEXPECTED_UPLOAD');}},'@/lib/finance':finance,'@/lib/financeReport':{},'@/pages/FinanceiroConsulta':{__esModule:true,default:()=>null},'@/lib/financeCostCenters':costCenters,
  '@/components/ui/button':{Button:({children,...props})=>React.createElement('button',props,children)},
  '@/components/admin/FinanceTotalReimbursement':{__esModule:true,default:()=>null},
  '@/components/admin/FinanceReimbursementReversal':{__esModule:true,default:()=>null},
  '@/components/admin/FinanceYearClosing':{__esModule:true,default:()=>null},
  '@/components/admin/FinanceOverview':{__esModule:true,default:()=>null},
  '@/components/ui/dialog':{Dialog:({open,children})=>open?children:null,DialogContent:Box,DialogTitle:Box,DialogDescription:Box}};
 vm.runInNewContext(transform(fs.readFileSync(new URL('../src/components/admin/FinanceManagement.jsx',import.meta.url),'utf8'),{transforms:['jsx','imports']}).code,{module,exports:module.exports,require:name=>{assert.ok(name in mocks,name);return mocks[name];},Intl,Date});
 return {...module.exports,requests};
}

test('Finance screen never fetches for unauthorized levels or renders stale data belonging to another actor',()=>{
 const record={id:'fake',details:{description:'PRIVATE_OTHER_ACTOR'},included:false};
 for(const level of ['student','trainee','member','leader','management_readonly']){
  const {default:Panel,requests}=load({data:{actor:'other',items:[record]}});
  const html=renderToStaticMarkup(React.createElement(Panel,{user:{id:'denied',status:'approved',access_level:level}}));
  assert.match(html,/Financeiro restrito/);assert.doesNotMatch(html,/PRIVATE_OTHER_ACTOR|Novo lançamento|Importar histórico/);
  assert.equal(requests[0].enabled,false);
 }
 const {default:Panel,requests}=load({data:{actor:'other',items:[record]}});
 const html=renderToStaticMarkup(React.createElement(Panel,{user:{id:'tech',status:'approved',access_level:'technician'}}));
 assert.equal(requests[0].enabled,true);assert.doesNotMatch(html,/PRIVATE_OTHER_ACTOR/);assert.match(html,/Carregando financeiro/);
});

test('authorized finance screen labels hidden rows pending and keeps them separate from cash totals',()=>{
 const data={actor:'tech',summary:{count:1,pending:1,incoming_cents:0,outgoing_cents:0,reimbursement_cash_cents:0,outstanding_cents:0},years:[2026],imports:[],reimbursements:[],items:[{id:'fake',entry_date:null,details:{description:'Hidden source row'},incoming_cents:0,outgoing_cents:1234,advance_cents:0,included:false,voided:false}]};
 const {default:Panel}=load({data});
 const html=renderToStaticMarkup(React.createElement(Panel,{user:{id:'tech',status:'approved',access_level:'technician'}}));
 assert.match(html,/Aguardando validação para compor o caixa/);assert.match(html,/Hidden source row/);
 assert.doesNotMatch(html,/Validar e incluir no caixa/,'validation requires opening the specific record and reviewing its effect');
});

test('only validated active debts expose total reimbursement and selection controls',()=>{
 const base={entry_date:'2026-12-01',details:{description:'Synthetic debt'},incoming_cents:0,outgoing_cents:0,advance_cents:1000,reimbursed_cents:200,track_advance:true,included:true,voided:false};
 const items=[{...base,id:'open'}, {...base,id:'pending',included:false},{...base,id:'cancelled',voided:true},{...base,id:'paid',reimbursed_cents:1000},{...base,id:'historical',track_advance:false}];
 const {default:Panel}=load({data:{actor:'tech',summary:{count:5,pending:1,incoming_cents:0,outgoing_cents:0,reimbursement_cash_cents:200,outstanding_cents:800},years:[2026],imports:[],reimbursements:[],items}});
 const html=renderToStaticMarkup(React.createElement(Panel,{user:{id:'tech',status:'approved',access_level:'technician'}}));
 assert.equal((html.match(/>Reembolsar total</g)||[]).length,1);
 assert.equal((html.match(/aria-label="Selecionar reembolso/g)||[]).length,1);
 assert.match(html,/Reembolsar selecionados/);assert.match(html,/Selecionar todos os reembolsáveis desta página/);
});

test('named administrator without technician level retains report and sharing but no financial editing controls',()=>{
 const user={id:'root',email:'teraroboticstl@gmail.com',status:'approved',access_level:'leader',role:'admin'};
 const {default:Panel}=load({data:{actor:'root',summary:{count:0},items:[],years:[2026],imports:[]}});
 const html=renderToStaticMarkup(React.createElement(Panel,{user}));
 assert.match(html,/Gerar relatório PDF/);assert.match(html,/Compartilhar visualização/);assert.doesNotMatch(html,/Novo lançamento|Reembolsar selecionados|Salvar lançamento/);
});

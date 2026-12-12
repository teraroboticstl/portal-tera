import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transform} from 'sucrase';
import * as finance from '../src/lib/finance.js';
function render(user,closed){
 const module={exports:{}};const requests=[];const Box=({children})=>React.createElement('div',null,children);const snapshot={cash_cents:1000,opening_cents:400,payable_cents:2000,receivable_cents:3000};
 const data={actor:user.id,snapshot,periods:closed?[{fiscal_year:2026,reason:'Historical closure',closed_at:'2026-12-12',snapshot}]:[],commitments:[]};
 const mocks={react:React,'@tanstack/react-query':{useQuery:o=>{requests.push(o);return {data};},useQueryClient:()=>({})},'@/api/supabaseClient':{supabase:{}},'@/api/financeClient':{createFinanceClient:()=>()=>{throw Error('UNEXPECTED_WRITE');}},'@/lib/finance':finance,'@/components/ui/dialog':{Dialog:({open,children})=>open?children:null,DialogContent:Box,DialogTitle:Box,DialogDescription:Box}};
 vm.runInNewContext(transform(fs.readFileSync(new URL('../src/components/admin/FinanceYearClosing.jsx',import.meta.url),'utf8'),{transforms:['jsx','imports']}).code,{module,exports:module.exports,require:n=>mocks[n],crypto,Date,Intl});
 return {html:renderToStaticMarkup(React.createElement(module.exports.default,{user,year:'2026'})),requests};
}
test('year closing shows open/closed state and separate obligations, without writes or lower-role access',()=>{
 for(const level of ['student','trainee','member','leader','management_readonly']){const r=render({id:'denied',status:'approved',access_level:level},false);assert.equal(r.html,'');assert.equal(r.requests[0].enabled,false);}
 const user={id:'tech',status:'approved',access_level:'technician'};
 const open=render(user,false).html;assert.match(open,/Fechar exercício 2026/);assert.match(open,/Restos a pagar/);assert.match(open,/Restos a receber/);assert.match(open,/Saldo inicial transportado/);assert.doesNotMatch(open,/Confirmar fechamento e transporte/);
 const closed=render(user,true).html;assert.match(closed,/Exercício encerrado/);assert.match(closed,/disabled=""/);
});

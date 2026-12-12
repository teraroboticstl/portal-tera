import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transform} from 'sucrase';
import {money} from '../src/lib/finance.js';

test('opening total reimbursement requires explicit confirmation with remaining amounts, creditors and date; it makes no write',()=>{
 const module={exports:{}};let calls=0;const Box=({children})=>React.createElement('div',null,children);
 const mocks={react:React,'@/api/supabaseClient':{supabase:{}},'@/api/financeClient':{createFinanceClient:()=>()=>{calls++;}},'@/lib/finance':{money},'@/components/ui/dialog':{Dialog:Box,DialogContent:Box,DialogTitle:Box,DialogDescription:Box}};
 vm.runInNewContext(transform(fs.readFileSync(new URL('../src/components/admin/FinanceTotalReimbursement.jsx',import.meta.url),'utf8'),{transforms:['jsx','imports']}).code,{module,exports:module.exports,require:n=>mocks[n],crypto,Date,Intl});
 const records=[{id:'a',revision:1,advance_cents:2500,reimbursed_cents:500,details:{description:'Synthetic A',counterparty:'Creditor A'}},{id:'b',revision:3,advance_cents:3333,reimbursed_cents:0,details:{description:'Synthetic B',counterparty:'Creditor B'}}];
 const html=renderToStaticMarkup(React.createElement(module.exports.default,{user:{id:'tech'},records}));
 assert.match(html,/Confirmar reembolso total/);assert.match(html,/53,33/);assert.match(html,/Creditor A/);assert.match(html,/Creditor B/);assert.match(html,/Data dos reembolsos/);assert.match(html,/Cancelar/);assert.match(html,/Confirmar reembolso de/);assert.match(html,/não faz transferência bancária/);assert.equal(calls,0);
});

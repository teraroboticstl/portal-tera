import React,{useState} from 'react';
import {supabase} from '@/api/supabaseClient';
import {createFinanceClient} from '@/api/financeClient';
import {money} from '@/lib/finance';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';

const call=createFinanceClient(supabase);
const field='mt-1 min-h-11 w-full rounded-lg border border-white/20 bg-[#0B0B0D] p-3 text-white';
export default function FinanceTotalReimbursement({user,records,onClose,onComplete}){
 const [items]=useState(()=>records.map(r=>({...r,request_id:crypto.randomUUID(),balance_cents:r.advance_cents-(r.reimbursed_cents||0)})));
 const [date,setDate]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Cuiaba',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 const [notes,setNotes]=useState('Reembolso total confirmado no painel'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const total=items.reduce((sum,r)=>sum+r.balance_cents,0);
 async function confirm(e){
  e.preventDefault();if(busy)return;setBusy(true);setError('');
  try{
   const result=await call(user.id,'reimburse_total',{items:items.map(({id,revision,request_id,balance_cents})=>({id,revision,request_id,balance_cents})),total_cents:total,payment_date:date,notes});
   await onComplete(result);onClose();
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent className="dark max-h-[90dvh] max-w-3xl overflow-y-auto border-white/20 bg-[#111217] text-white"><DialogTitle>Confirmar reembolso total</DialogTitle><DialogDescription className="text-slate-300">Confira os registros e confirme somente se os pagamentos já foram feitos ou estão sendo registrados nesta data. Esta ação registra a compensação no financeiro; não faz transferência bancária.</DialogDescription><form onSubmit={confirm} className="space-y-4"><p className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 text-lg font-bold text-amber-200">Total a compensar: {money(total)} · {items.length} lançamento(s)</p><ul className="max-h-60 space-y-2 overflow-y-auto">{items.map(r=><li key={r.id} className="rounded-lg border border-white/10 p-3"><p className="font-semibold">{r.details.description}</p><p className="text-sm text-slate-300">{r.details.counterparty||'Credor não informado'} · {money(r.balance_cents)}</p></li>)}</ul><p className="text-sm text-slate-300">O saldo a reembolsar destes registros ficará zerado. Serão registrados reembolsos que reduzem o caixa em {money(total)}, preservando o histórico das compras. A compra não será contada novamente como despesa.</p><label className="block text-sm">Data dos reembolsos<input required disabled={busy} type="date" className={field} value={date} onChange={e=>setDate(e.target.value)}/></label><label className="block text-sm">Observação / referência do comprovante<input disabled={busy} maxLength={1000} className={field} value={notes} onChange={e=>setNotes(e.target.value)}/></label>{error&&<p role="alert" className="text-red-300">{error}</p>}<div className="flex flex-wrap justify-end gap-3"><button disabled={busy} type="button" className="min-h-11 rounded-lg border border-white/20 bg-[#161b25] px-4 text-white" onClick={onClose}>Cancelar</button><button disabled={busy||!items.length||total<=0} type="submit" className="min-h-11 rounded-lg bg-red-600 px-4 text-white hover:bg-red-700">{busy?'Registrando…':`Confirmar reembolso de ${money(total)}`}</button></div></form></DialogContent></Dialog>;
}

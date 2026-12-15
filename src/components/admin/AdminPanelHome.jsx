import React from 'react';
import {Users,Clock,Heart,Cpu,Archive,Package,HardDrive,Bot,Eye,GraduationCap,ClipboardList,ContactRound,LockKeyhole,Pencil,ArrowRight} from 'lucide-react';
import {ADMIN_PANELS,adminPanelAccess} from '@/lib/adminPanelAccess';

export const PANEL_ICONS={pdis:ClipboardList,management_readonly:Eye,member_registry:ContactRound,finance:ClipboardList,page_visibility:Eye,users:Users,tournament:Clock,robots:Cpu,sponsors:Heart,products:Package,fll_simulators:Bot,ava:GraduationCap,season_close:Archive,google_drive:HardDrive};
export const PANEL_ACCESS_LABELS={edit:'Consultar e editar',read:'Somente leitura',denied:'Sem acesso'};
const PANEL_GROUPS=[
 ['people','Pessoas e formação','Cadastros, acesso e desenvolvimento dos integrantes.',['users','member_registry','pdis','ava']],
 ['competitions','Equipes e competições','Robôs, torneios, simuladores e temporadas.',['robots','tournament','fll_simulators','season_close']],
 ['resources','Recursos e parcerias','Finanças, patrocinadores e produtos do time.',['finance','sponsors','products']],
 ['management','Gestão e infraestrutura','Consultas de gestão, páginas e integração com o Drive.',['management_readonly','page_visibility','google_drive']],
];
export default function AdminPanelHome({user,onSelect}){
 return <section aria-labelledby="admin-home-title" className="space-y-6">
  <header><h2 id="admin-home-title" className="text-2xl font-bold">Escolha um subpainel</h2><p className="mt-2 text-sm text-gray-400">As opções abaixo refletem as permissões da sua conta.</p></header>
  <div aria-label="Legenda das permissões" className="flex flex-wrap gap-x-6 gap-y-3 text-sm"><span className="flex items-center gap-2 text-emerald-300"><Pencil className="h-4 w-4" aria-hidden="true"/>Consultar e editar</span><span className="flex items-center gap-2 text-slate-300"><Eye className="h-4 w-4" aria-hidden="true"/>Somente leitura</span><span className="flex items-center gap-2 text-gray-500"><LockKeyhole className="h-4 w-4" aria-hidden="true"/>Sem acesso</span></div>
  <div className="space-y-10">{PANEL_GROUPS.map(([group,title,summary,panels])=><section key={group} aria-labelledby={`admin-category-${group}`} className="space-y-4"><header className="border-b border-white/10 pb-3"><h3 id={`admin-category-${group}`} className="text-xl font-semibold">{title}</h3><p className="mt-1 text-sm text-gray-400">{summary}</p></header><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{panels.map(panel=>ADMIN_PANELS.find(([key])=>key===panel)).map(([key,label,description])=>{
   const access=adminPanelAccess(user,key),Icon=PANEL_ICONS[key],StateIcon=access==='edit'?Pencil:access==='read'?Eye:LockKeyhole;
   return <button key={key} type="button" disabled={access==='denied'} onClick={()=>onSelect(key)} aria-label={`${label} — ${PANEL_ACCESS_LABELS[access]}`} className={`group flex min-h-44 flex-col items-start rounded-2xl border p-5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white ${access==='denied'?'cursor-not-allowed border-white/5 bg-[#101115] text-gray-500':access==='read'?'border-slate-500/30 bg-[#111217] text-slate-100 hover:border-slate-400 hover:bg-[#191c23]':'border-red-500/25 bg-[#111217] text-white hover:border-red-500 hover:bg-[#191519]'}`}>
    <span className="mb-4 flex w-full items-center justify-between gap-3"><Icon className={`h-6 w-6 ${access==='edit'?'text-red-500':''}`} aria-hidden="true"/><span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${access==='edit'?'bg-emerald-400/10 text-emerald-300':access==='read'?'bg-slate-400/10 text-slate-300':'bg-white/5 text-gray-500'}`}><StateIcon className="h-3.5 w-3.5" aria-hidden="true"/>{PANEL_ACCESS_LABELS[access]}</span></span>
    <span className="text-lg font-semibold">{label}</span><span className={`mt-2 flex-1 text-sm ${access==='denied'?'text-gray-500':'text-gray-400'}`}>{description}</span>{access!=='denied'&&<span className="mt-4 flex items-center gap-2 text-sm">Abrir subpainel<ArrowRight className="h-4 w-4" aria-hidden="true"/></span>}
   </button>;
  })}</div></section>)}</div>
 </section>;
}

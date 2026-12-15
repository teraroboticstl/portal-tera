import React, { useEffect, useState } from 'react';
import { Menu, LayoutDashboard } from 'lucide-react';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import {ADMIN_PANELS,ADMIN_PANEL_GROUPS,adminPanelAccess} from '@/lib/adminPanelAccess';
import {PANEL_ICONS,PANEL_ACCESS_LABELS} from './AdminPanelHome';

export function AdminPanelMenu({ user, onSelected }) {
  return <TabsList aria-label="Painéis do administrador" className="flex h-auto w-full flex-col items-stretch gap-1 bg-transparent p-0">
    {ADMIN_PANEL_GROUPS.map(([group,title,,panels])=><div key={group} role="presentation" className="mb-4 w-full space-y-1 last:mb-0"><h3 className="mb-2 border-b border-white/10 px-3 pb-2 pt-3 text-xs font-semibold text-gray-400">{title}</h3>{panels.map(panel=>ADMIN_PANELS.find(([key])=>key===panel)).map(([key,label])=>{const access=adminPanelAccess(user,key),Icon=PANEL_ICONS[key];return <TabsTrigger key={key} value={key} disabled={access==='denied'} onClick={onSelected} className={`min-h-11 w-full justify-start whitespace-normal rounded-lg px-3 py-3 text-left text-sm text-gray-300 disabled:opacity-40 ${access==='read'?'data-[state=active]:bg-slate-700':'data-[state=active]:bg-[#E10600]'} data-[state=active]:text-white`}><Icon className="mr-3 h-4 w-4 shrink-0" aria-hidden="true"/><span>{label}<span className="mt-0.5 block text-[10px] font-normal opacity-75">{PANEL_ACCESS_LABELS[access]}</span></span></TabsTrigger>;})}</div>)}
  </TabsList>;
}

export default function AdminSidebar({ user, onHome }) {
  const [mobile,setMobile] = useState(()=>typeof window!=='undefined' && window.matchMedia('(max-width: 1023px)').matches);
  const [open,setOpen] = useState(false);
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 1023px)');
    const change=()=>{setMobile(media.matches);if(!media.matches)setOpen(false);};
    change();media.addEventListener('change',change);return()=>media.removeEventListener('change',change);
  },[]);
  // One tab list is mounted at a time, preserving unique ARIA IDs and keyboard navigation.
  if(mobile)return <div className="mb-4"><Sheet open={open} onOpenChange={setOpen}><SheetTrigger asChild><Button variant="outline" className="min-h-11 border-white/20 bg-[#111217] text-white"><Menu className="mr-2 h-4 w-4"/>Menu do painel</Button></SheetTrigger><SheetContent side="left" className="dark w-[min(85vw,320px)] overflow-y-auto border-white/15 bg-[#111217] p-5 text-white"><SheetHeader className="mb-6 text-left"><SheetTitle className="text-white">Painel administrador</SheetTitle><SheetDescription className="text-gray-400">Escolha o painel que deseja acessar.</SheetDescription></SheetHeader><Button onClick={()=>{setOpen(false);onHome();}} variant="outline" className="mb-4 min-h-11 w-full justify-start border-white/20 bg-[#161b25] text-white"><LayoutDashboard className="mr-2 h-4 w-4"/>Início do painel</Button><AdminPanelMenu user={user} onSelected={()=>setOpen(false)}/></SheetContent></Sheet></div>;
  return <aside aria-label="Navegação do administrador" className="sticky top-5 max-h-[calc(100dvh-40px)] self-start overflow-y-auto rounded-xl border border-[#1F222B] bg-[#111217] p-4"><h2 className="mb-4 px-3 text-xs font-semibold uppercase tracking-wider text-gray-400">Administração</h2><Button onClick={onHome} variant="outline" className="mb-4 min-h-11 w-full justify-start border-white/20 bg-[#161b25] text-white"><LayoutDashboard className="mr-2 h-4 w-4"/>Início do painel</Button><AdminPanelMenu user={user}/></aside>;
}

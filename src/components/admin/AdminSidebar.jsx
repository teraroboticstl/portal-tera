import React, { useEffect, useState } from 'react';
import { Users, Clock, Heart, Cpu, Archive, Package, HardDrive, Bot, Eye, GraduationCap, ClipboardList, ContactRound, Menu } from 'lucide-react';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { canShowTeamRegistry } from '@/lib/teamRegistry';
import { canShowFinance } from '@/lib/finance';

const PANELS = [
  ['pdis','Todos os PDIs',ClipboardList],
  ['management_readonly','Gestão-leitura',Eye],
  ['member_registry','Cadastro dos membros',ContactRound],
  ['finance','Financeiro',ClipboardList],
  ['page_visibility','Visibilidade de Páginas',Eye],
  ['users','Usuários',Users],
  ['tournament','Torneio',Clock],
  ['robots','Robôs',Cpu],
  ['sponsors','Patrocinadores',Heart],
  ['products','Produtos',Package],
  ['fll_simulators','Simuladores FLL',Bot],
  ['ava','Cursos',GraduationCap],
  ['season_close','Encerrar Temporada',Archive],
  ['google_drive','Google Drive',HardDrive],
];

export function AdminPanelMenu({ user, onSelected }) {
  return <TabsList aria-label="Painéis do administrador" className="flex h-auto w-full flex-col items-stretch gap-1 bg-transparent p-0">
    {PANELS.filter(([key])=>(key!=='member_registry'||canShowTeamRegistry(user))&&(key!=='finance'||canShowFinance(user))).map(([key,label,Icon])=>
      <TabsTrigger key={key} value={key} onClick={onSelected} className="min-h-11 w-full justify-start whitespace-normal rounded-lg px-3 py-3 text-left text-sm text-gray-300 data-[state=active]:bg-[#E10600] data-[state=active]:text-white"><Icon className="mr-3 h-4 w-4 shrink-0" aria-hidden="true"/><span>{label}</span></TabsTrigger>)}
  </TabsList>;
}

export default function AdminSidebar({ user }) {
  const [mobile,setMobile] = useState(()=>typeof window!=='undefined' && window.matchMedia('(max-width: 1023px)').matches);
  const [open,setOpen] = useState(false);
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 1023px)');
    const change=()=>{setMobile(media.matches);if(!media.matches)setOpen(false);};
    change();media.addEventListener('change',change);return()=>media.removeEventListener('change',change);
  },[]);
  // One tab list is mounted at a time, preserving unique ARIA IDs and keyboard navigation.
  if(mobile)return <div className="mb-4"><Sheet open={open} onOpenChange={setOpen}><SheetTrigger asChild><Button variant="outline" className="min-h-11 border-white/20 bg-[#111217] text-white"><Menu className="mr-2 h-4 w-4"/>Menu do painel</Button></SheetTrigger><SheetContent side="left" className="dark w-[min(85vw,320px)] overflow-y-auto border-white/15 bg-[#111217] p-5 text-white"><SheetHeader className="mb-6 text-left"><SheetTitle className="text-white">Painel administrador</SheetTitle><SheetDescription className="text-gray-400">Escolha o painel que deseja acessar.</SheetDescription></SheetHeader><AdminPanelMenu user={user} onSelected={()=>setOpen(false)}/></SheetContent></Sheet></div>;
  return <aside aria-label="Navegação do administrador" className="sticky top-5 max-h-[calc(100dvh-40px)] self-start overflow-y-auto rounded-xl border border-[#1F222B] bg-[#111217] p-4"><h2 className="mb-4 px-3 text-xs font-semibold uppercase tracking-wider text-gray-400">Administração</h2><AdminPanelMenu user={user}/></aside>;
}

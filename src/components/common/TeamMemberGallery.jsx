import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/api/supabaseClient';
import { membershipStatusLabel,membershipStatusClass } from '@/lib/teamRegistry';

const groups=[['active','Membros atuais'],['mentor','Mentores'],['former','Ex-membros'],['visitor','Convidados']];
export default function TeamMemberGallery(){
  const query=useQuery({queryKey:['public-team-member-gallery'],queryFn:async()=>{
    const {data,error}=await supabase.rpc('team_member_gallery');
    if(error||!Array.isArray(data))throw new Error('Não foi possível carregar a galeria dos membros.');
    return data;
  },staleTime:30000});
  if(query.isPending)return <p className="p-6 text-center text-gray-400" role="status">Carregando membros…</p>;
  if(query.isError)return <section className="p-6 text-center text-gray-300"><p role="alert">Não foi possível carregar a galeria dos membros.</p><button className="min-h-11 underline" onClick={()=>query.refetch()}>Tentar novamente</button></section>;
  if(!query.data.length)return null;
  return <section className="bg-black px-6 py-16" aria-label="Galeria dos membros"><div className="mx-auto max-w-7xl space-y-10"><h2 className="text-3xl font-black text-white">Quem faz parte da nossa história</h2>{groups.map(([status,title])=>{
    const members=query.data.filter(member=>member.membership_status===status);
    return members.length>0&&<section key={status}><h3 className="mb-5 text-xl font-bold text-white">{title}</h3><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{members.map(member=><article key={member.id} className="overflow-hidden rounded-xl border border-white/10 bg-white/5"><img src={member.official_photo_url} alt={member.full_name} loading="lazy" className="aspect-[4/5] w-full object-cover"/><div className="p-3"><h4 className="break-words font-semibold text-white">{member.full_name}</h4><p className={`text-sm ${membershipStatusClass(status)}`}>{membershipStatusLabel(status)}</p></div></article>)}</div></section>;
  })}</div></section>;
}

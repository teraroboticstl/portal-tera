import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/AuthContext';
import { supabase } from '@/api/supabaseClient';
import { createTeamRegistryClient } from '@/api/teamRegistryClient';
import { isMissingRegistryValue } from '@/lib/teamRegistry';
import { RegistryFields } from '@/components/admin/TeamMemberRegistry';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
const api = createTeamRegistryClient(supabase);

function Completion({ user, children }) {
  const cache = useQueryClient(), [dismissed,setDismissed] = useState(false), [data,setData] = useState({}), [busy,setBusy] = useState(false), [error,setError] = useState('');
  const query = useQuery({queryKey:['team-registry-own',user.id],queryFn:()=>api.status(user.id),retry:false,staleTime:0,gcTime:0,refetchOnWindowFocus:false});
  const packet = !query.isError && !query.isFetching && query.data?.actor===user.id ? query.data : null;
  const fields = packet?.fields.filter(f=>f.self_fill && isMissingRegistryValue(packet.record?.data?.[f.key])) || [];
  async function submit(event) {
    event.preventDefault();setBusy(true);setError('');
    const changes = Object.fromEntries(fields.filter(f=>!isMissingRegistryValue(data[f.key])).map(f=>[f.key,data[f.key]]));
    try {const result = await api.fill(user.id,{revision:packet.record.revision,data:changes});cache.setQueryData(['team-registry-own',user.id],result);setData({});if(!result.required)setDismissed(true);}
    catch(failure) {setError(failure.message);await query.refetch();setData({});} finally {setBusy(false);}
  }
  return <>{children}
    {query.isError && query.error.code!=='NOT_INSTALLED' && !dismissed && <aside role="status" className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl border border-white/20 bg-[#111217] p-4 text-white"><p>Não foi possível conferir os campos do seu cadastro.</p><Button onClick={()=>query.refetch()}>Tentar novamente</Button><Button variant="ghost" onClick={()=>setDismissed(true)}>Depois</Button></aside>}
    <Dialog open={!!packet?.required && !dismissed} onOpenChange={open=>{if(!open&&!busy)setDismissed(true);}}><DialogContent className="dark max-h-[85vh] max-w-2xl overflow-y-auto border-white/20 bg-[#111217] text-white">
      <DialogTitle>Complete seu cadastro no Time Tera</DialogTitle><DialogDescription className="text-gray-300">Preencha os campos ausentes da sua própria ficha. As informações ficam restritas a você, Técnicos, Gestão-leitura e à conta administradora autorizada. Para corrigir dados já preenchidos, procure um Técnico.</DialogDescription>
      <form className="space-y-5" onSubmit={submit}><fieldset disabled={busy}><RegistryFields fields={fields} data={data} setData={setData} editable /></fieldset>
        {error && <p role="alert" className="text-red-300">{error}</p>}<div className="flex flex-wrap gap-3"><Button type="submit" disabled={busy} className="bg-red-600 text-white">{busy?'Salvando…':'Salvar campos preenchidos'}</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>setDismissed(true)}>Preencher depois</Button></div>
      </form>
    </DialogContent></Dialog>
  </>;
}
export default function TeamRegistryCompletion({ children }) {
  const {user,isAuthenticated,isLoadingAuth} = useAuth();
  return !isLoadingAuth && isAuthenticated && user?.status==='approved' && ['trainee','member','leader','technician'].includes(user.access_level)
    ? <Completion key={user.id} user={user}>{children}</Completion> : children;
}

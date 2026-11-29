import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/api/supabaseClient';
import { createTeamRegistryClient } from '@/api/teamRegistryClient';
import { validateRegistryImport, MEMBERSHIP_STATUSES, membershipStatusLabel } from '@/lib/teamRegistry';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

const api = createTeamRegistryClient(supabase);
const input = 'mt-1 min-h-11 w-full rounded-lg border border-white/20 bg-[#0B0B0D] p-3 text-base text-white';

export function RegistryFields({ fields, data, setData, editable }) {
  return <div className="grid gap-4 sm:grid-cols-2">{fields.map(field => <label key={field.key} className="min-w-0 text-sm">
    {field.label}{field.required ? ' *' : ''}
    {!editable ? <span className="mt-1 block whitespace-pre-wrap break-words rounded-lg bg-black/20 p-3">{data[field.key] || 'Não informado'}</span>
      : field.kind === 'textarea' ? <textarea className={input} maxLength={4000} value={data[field.key] || ''} onChange={e => setData({ ...data, [field.key]:e.target.value })} />
        : <input className={input} type={['email','date'].includes(field.kind) ? field.kind : 'text'} maxLength={4000} value={data[field.key] || ''} onChange={e => setData({ ...data, [field.key]:e.target.value })} />}
  </label>)}</div>;
}

export function RegistryDetail({ user, packet, onChanged, onClose }) {
  const { record, fields, can_edit:canEdit } = packet;
  const [data, setData] = useState(record.data), [busy,setBusy] = useState(false), [error,setError] = useState('');
  const [membershipStatus,setMembershipStatus] = useState(record.membership_status || 'active');
  const [search,setSearch] = useState(''), [users,setUsers] = useState([]), [selected,setSelected] = useState(''), [merge,setMerge] = useState(null), [confirmMerge,setConfirmMerge] = useState(false);
  async function run(action) {
    setBusy(true); setError(''); setUsers([]);
    try { const result=await action(); onChanged(result.record?.id); } catch(failure) { setError(failure.message); } finally { setBusy(false); }
  }
  async function find() {
    setBusy(true); setError(''); setUsers([]); setSelected('');setMerge(null);setConfirmMerge(false);
    try { setUsers((await api.users(user.id,search)).items); } catch(failure) { setError(failure.message); } finally { setBusy(false); }
  }
  async function choose(person) {
    setSelected('');setMerge(null);setConfirmMerge(false);setError('');setBusy(true);
    try {if(person.registry_id)setMerge((await api.read(user.id,person.registry_id)).record);setSelected(person.id);}
    catch(failure){setError(failure.message);}finally{setBusy(false);}
  }
  return <section className="space-y-5 rounded-xl border border-white/20 bg-[#111217] p-4 sm:p-6" aria-label="Ficha do membro">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-xl font-bold">Ficha do membro</h3><Button variant="outline" onClick={onClose}>Fechar ficha</Button></div>
    <p className="text-sm text-gray-300">{record.user_id ? 'Cadastro vinculado a uma conta do Portal.' : 'Cadastro não vinculado.'} Revisão {record.revision}.</p>
    {canEdit ? <form className="space-y-4" onSubmit={e => { e.preventDefault(); run(() => api.update(user.id,{ id:record.id,revision:record.revision,data,membership_status:membershipStatus })); }}>
      <fieldset disabled={busy} className="space-y-4"><label className="block text-sm">Status do membro<select className={input} value={membershipStatus} onChange={e=>setMembershipStatus(e.target.value)}>{MEMBERSHIP_STATUSES.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><span className="mt-1 block text-xs text-gray-400">Este status não altera o nível de acesso ao Portal.</span></label><RegistryFields fields={fields} data={data} setData={setData} editable={canEdit} /></fieldset>
      {canEdit && <Button type="submit" disabled={busy} className="bg-red-600 text-white">Salvar ficha</Button>}
    </form> : <><p className="text-sm">Status do membro: {membershipStatusLabel(record.membership_status)}</p><RegistryFields fields={fields} data={data} editable={false} /></>}
    {canEdit && <section className="space-y-3 border-t border-white/15 pt-4"><h4 className="font-semibold">Vínculo com usuário do Portal</h4>
      {record.user_id ? <><p className="text-sm text-gray-300">Retirar o vínculo preserva os dados e não altera a conta nem suas permissões.</p><Button disabled={busy} variant="outline" onClick={() => run(() => api.link(user.id,{ id:record.id,revision:record.revision,user_id:null }))}>Desvincular conta</Button></>
        : <><p className="text-sm text-gray-300">Busque o nome ou e-mail da conta correta. A vinculação não concede níveis de acesso.</p>
          <label className="block text-sm">Buscar conta<input value={search} maxLength={180} className={input} onChange={e => {setSearch(e.target.value);setUsers([]);setSelected('');setMerge(null);setConfirmMerge(false);}} /></label>
          <Button disabled={busy || search.trim().length < 3} variant="outline" onClick={find}>Buscar usuários</Button>
          {users.map(person => <label key={person.id} className="flex min-h-11 items-center gap-3 text-sm"><input type="radio" name="registry-account" disabled={busy} checked={selected===person.id} onChange={() => choose(person)} /><span>{person.full_name} - {person.email}{person.has_record ? ' (já possui ficha; revisar mesclagem)' : ''}</span></label>)}
          {merge && <div className="space-y-3 rounded-lg border border-amber-400/40 p-3"><p className="text-sm">A conta já tem uma ficha. Os campos preenchidos nessa ficha serão mantidos. Dados da planilha preencherão somente suas lacunas; a ficha de origem será preservada no histórico.</p><RegistryFields fields={fields} data={merge.data} editable={false}/><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={confirmMerge} onChange={e=>setConfirmMerge(e.target.checked)}/>Revisei as fichas e confirmo que pertencem à mesma pessoa.</label></div>}
          {selected && <><p className="text-sm text-amber-200">Confirme que a ficha e a conta selecionada pertencem à mesma pessoa.</p><Button disabled={busy || !!merge && !confirmMerge} className="bg-red-600" onClick={() => run(() => api.link(user.id,{ id:record.id,revision:record.revision,user_id:selected,confirm_merge:!!merge&&confirmMerge,target_revision:merge?.revision }))}>{merge?'Mesclar fichas e confirmar vínculo':'Confirmar vínculo com a conta selecionada'}</Button></>}
        </>}
    </section>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {!!packet.audit?.length && <details><summary className="cursor-pointer text-sm">Histórico de operações</summary><ul className="mt-3 space-y-2 text-sm text-gray-400">{packet.audit.map(event => <li key={event.id}>{new Date(event.created_at).toLocaleString('pt-BR')} - {event.action}{event.field_keys.length ? ` (${event.field_keys.join(', ')})` : ''}</li>)}</ul></details>}
  </section>;
}

export default function TeamMemberRegistry({ user }) {
  const cache = useQueryClient();
  const [search,setSearch] = useState(''), [filter,setFilter] = useState('all'), [cursors,setCursors] = useState([null]);
  const [recordId,setRecordId] = useState(null), [error,setError] = useState(''), [busy,setBusy] = useState(false);
  const [payload,setPayload] = useState(null), [preview,setPreview] = useState(null), [notice,setNotice] = useState('');
  const after = cursors.at(-1);
  const query = useQuery({ queryKey:['team-registry',user.id,user.access_level,search,filter,after],queryFn:() => api.list(user.id,{ search,status:filter,after }),retry:false,staleTime:0,gcTime:0,refetchInterval:30000 });
  // Editing is a stable snapshot; polling/focus refetch must not unmount a dirty form.
  // Every save is still authorized server-side and checks the record revision.
  const detail = useQuery({ queryKey:['team-registry-detail',user.id,user.access_level,recordId],queryFn:() => api.read(user.id,recordId),enabled:!!recordId,retry:false,staleTime:0,gcTime:0,refetchInterval:false,refetchOnWindowFocus:false,refetchOnReconnect:false });
  const packet = !query.isError && !query.isFetching && query.data?.actor===user.id ? query.data : null;
  const detailPacket = !detail.isError && !detail.isFetching && detail.data?.actor===user.id && detail.data.record?.id===recordId ? detail.data : null;
  async function refresh() {
    await cache.invalidateQueries({ queryKey:['team-registry'] });
    await cache.invalidateQueries({ queryKey:['team-registry-detail'] });
    await cache.invalidateQueries({ queryKey:['team-registry-own'] });
  }
  async function readImport(event) {
    const file = event.target.files?.[0]; setError(''); setPayload(null); setPreview(null); setNotice('');
    if (!file) return;
    try {
      if (file.size>4000000) throw Error('O arquivo de importação deve ter até 4 MB e 500 registros por lote.');
      const data = validateRegistryImport(JSON.parse(await file.text()));
      setBusy(true); const result = await api.preview(user.id,data); setPayload(data); setPreview(result);
    } catch(failure) { setError(failure.message); } finally {setBusy(false);event.target.value='';}
  }
  async function importRows() {
    setBusy(true); setError('');
    try {
      const result = await api.import(user.id,payload);
      setNotice(`${result.count} registros processados. Campos existentes foram preservados. Confira os não vinculados e as divergências.`);
      setPreview(result); setPayload(null); await refresh();
    } catch(failure) {setError(failure.message);} finally {setBusy(false);}
  }
  async function activate() {
    setBusy(true);setError('');
    try {await api.activate(user.id,!packet.enabled);await refresh();} catch(failure) {setError(failure.message);} finally {setBusy(false);}
  }
  return <section className="dark space-y-5 text-white"><h2 className="text-2xl font-bold">Cadastro dos membros</h2>
    <p className="text-sm text-gray-300">Consulta restrita a Técnicos, Gestão-leitura e à conta administradora autorizada. Somente Técnicos e essa conta podem editar ou vincular fichas.</p>
    <div className="grid gap-4 sm:grid-cols-2"><label>Buscar cadastro<input className={input} value={search} maxLength={180} onChange={e => {setSearch(e.target.value);setCursors([null]);setRecordId(null);}} /></label>
      <label>Vínculo<select className={input} value={filter} onChange={e => {setFilter(e.target.value);setCursors([null]);setRecordId(null);}}><option value="all">Todos</option><option value="linked">Vinculados</option><option value="unlinked">Não vinculados</option></select></label></div>
    <Button variant="outline" disabled={query.isFetching} onClick={() => {setRecordId(null);refresh();}}>Atualizar cadastros</Button>
    {query.isError ? <p role="alert" className="text-red-300">{query.error.message}</p> : !packet ? <p role="status">Confirmando acesso ao cadastro…</p> : <>
      {packet.counts && <p role="status" className="text-sm text-gray-300">{packet.counts.total} cadastros no total: {packet.counts.linked} vinculados e {packet.counts.unlinked} não vinculados. {packet.counts.imported} fichas contêm dados da planilha. Esta página mostra até 50 registros.</p>}
      {packet.can_edit && <details className="rounded-xl border border-white/20 p-4"><summary className="cursor-pointer font-semibold">Importar dados e solicitar atualização</summary><div className="mt-4 space-y-4">
        <p className="text-sm text-gray-300">Use o JSON privado preparado a partir da planilha validada. Revise o mapeamento das colunas e o resultado antes de confirmar. A importação não altera contas, níveis, login ou arquivos do Drive.</p>
        <label className="block text-sm">Arquivo de dados preparado<input type="file" accept=".json,application/json" disabled={busy} onChange={readImport} className="mt-2 block w-full text-sm" /></label>
        {preview && <div className="space-y-2 text-sm"><p>{preview.count} registros analisados; {preview.outcomes.filter(r=>r.match==='ambiguous').length} com coincidência ambígua; {preview.outcomes.filter(r=>r.match==='unlinked').length} não vinculados; {preview.outcomes.filter(r=>r.conflicting_fields.length).length} com campos divergentes preservados.</p>
          {payload && <details><summary className="cursor-pointer">Revisar colunas e preenchimento pessoal</summary><ul className="mt-2 space-y-2">{payload.fields.map(f=><li key={f.key}>{f.label}: {f.self_fill?'membro preenche se estiver ausente':'somente Técnicos editam'}{f.required?' (obrigatório)':''}</li>)}</ul></details>}
          <details><summary className="cursor-pointer">Revisar todos os vínculos propostos e divergências</summary>{preview.outcomes.map(r=><p key={r.source_key} className="mt-2 break-words text-gray-400">{r.record_name||r.source_key}: {r.match==='linked'?'vinculado':r.match==='ambiguous'?'ambíguo; revisão necessária':'não vinculado'}{r.linked_account?` - ${r.linked_account.name} (${r.linked_account.email})`:''}{r.conflicting_fields.length ? `; revisar ${r.conflicting_fields.join(', ')}` : ''}</p>)}</details>
          {payload && <Button disabled={busy} onClick={importRows} className="bg-red-600">Confirmar importação dos registros analisados</Button>}
        </div>}
        <p className="text-sm">Solicitação de preenchimento pessoal: {packet.enabled ? 'ativa' : 'desativada'}. Os campos pessoais permitidos são definidos no mapeamento da planilha.</p>
        <Button disabled={busy || !packet.fields.length} variant="outline" onClick={activate}>{packet.enabled ? 'Desativar solicitação' : 'Solicitar preenchimento no próximo acesso'}</Button>
      </div></details>}
      {notice && <p role="status" className="text-green-300">{notice}</p>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {!packet.items.length ? <p>Nenhum cadastro neste recorte.</p> : <div className="space-y-3">{packet.items.map(record => <article key={record.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/15 bg-[#111217] p-4">
        <div className="min-w-0"><h3 className="break-words font-semibold">{record.display_name}</h3><p className="mt-1 text-sm text-red-300">{membershipStatusLabel(record.membership_status)}</p><p className="break-words text-sm text-gray-400">{record.user_id ? 'Vinculado' : 'Não vinculado'} - {record.missing} campos obrigatórios ausentes</p><p className="break-words text-sm text-gray-400">{record.emails.join(' / ')}</p></div>
        <Button variant="outline" onClick={() => {setRecordId(record.id);setError('');}}>{packet.can_edit ? 'Consultar e editar ficha' : 'Consultar ficha'}</Button>
      </article>)}</div>}
      <nav aria-label="Páginas dos cadastros" className="flex gap-3"><Button variant="outline" disabled={cursors.length===1} onClick={() => {setCursors(c=>c.slice(0,-1));setRecordId(null);}}>Anterior</Button><Button variant="outline" disabled={!packet.has_more} onClick={() => {setCursors(c=>[...c,packet.next_cursor]);setRecordId(null);}}>Próxima</Button></nav>
    </>}
    <Dialog open={!!recordId} onOpenChange={open=>{if(!open)setRecordId(null);}}><DialogContent className="dark max-h-[90dvh] max-w-4xl overflow-y-auto border-white/20 bg-[#111217] p-3 text-white sm:p-5"><DialogTitle className="sr-only">Consulta de ficha do membro</DialogTitle><DialogDescription className="sr-only">Cadastro privado. A edição é restrita aos Técnicos e à conta administradora autorizada.</DialogDescription>
      {recordId && (detail.isError ? <p role="alert" className="text-red-300">{detail.error.message}</p> : detailPacket ? <RegistryDetail key={`${user.id}:${recordId}:${detailPacket.record.revision}`} user={user} packet={detailPacket} onChanged={id=>{if(id)setRecordId(id);refresh();}} onClose={() => setRecordId(null)} /> : <p role="status">Carregando ficha…</p>)}
    </DialogContent></Dialog>
  </section>;
}

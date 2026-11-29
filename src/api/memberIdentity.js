export function applyMemberIdentity(profile, identity) {
  if (!identity?.registry_linked) return profile;
  return {...profile,registry_linked:true,registry_name:identity.registry_name,
    full_name:identity.registry_name || 'Membro do Time',
    official_photo_url:identity.official_photo_url || null,
    avatar_url:identity.official_photo_url || profile.google_avatar_url || profile.avatar_url || '',
    membership_status:identity.membership_status};
}

export async function withMemberIdentities(client, profiles) {
  if (!profiles?.length) return profiles;
  const identities=[];
  for(let offset=0;offset<profiles.length;offset+=200){
    const {data,error}=await client.rpc('team_member_identities',{p_user_ids:profiles.slice(offset,offset+200).map(p=>p.id)});
    if(error) throw new Error('Não foi possível confirmar os nomes e fotos oficiais dos membros. Atualize a página.');
    if(!Array.isArray(data)) throw new Error('Resposta de identidade inválida.');
    identities.push(...data);
  }
  const byId=new Map(identities.map(identity=>[identity.user_id,identity]));
  return profiles.map(profile=>applyMemberIdentity(profile,byId.get(profile.id)));
}

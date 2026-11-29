export function validateMemberPhoto(file) {
  const b=file?.buffer;
  const valid=b && ((file.mimeType==='image/jpeg' && b[0]===255 && b[1]===216 && b[2]===255)
    || (file.mimeType==='image/png' && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))
    || (file.mimeType==='image/webp' && b.subarray(0,4).toString()==='RIFF' && b.subarray(8,12).toString()==='WEBP'));
  if(!valid || b.length>4*1024*1024) throw new Error('Selecione uma foto JPG, PNG ou WebP de até 4 MB.');
}

export async function authorizeMemberPhoto(client, actor, recordId) {
  if(!/^[0-9a-f-]{36}$/i.test(recordId||''))throw new Error('Ficha inválida.');
  const {data,error}=await client.rpc('team_registry',{p_action:'read',p_data:{id:recordId}});
  if(error || data?.actor!==actor || data?.action!=='read' || data?.can_edit!==true || data?.record?.id!==recordId)
    throw new Error('Foto oficial restrita aos Técnicos e à conta administradora autorizada.');
}

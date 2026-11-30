export async function authorizeFinanceFiles(client,actor){
 const {data,error}=await client.rpc('portal_finance',{p_action:'status',p_data:{}});
 if(error||data?.actor!==actor||data?.action!=='status'||data?.allowed!==true)throw Object.assign(Error('Acesso restrito ao Financeiro.'),{status:403});
}
export function validateFinanceFile(file){
 const b=file?.buffer;
 const type=file?.mimeType;
 const valid=b&&((type==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255)
  ||(type==='image/png'&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))
  ||(type==='image/webp'&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')
  ||(type==='application/pdf'&&b.subarray(0,5).toString()==='%PDF-')
  ||(type==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'&&b[0]===80&&b[1]===75));
 if(!valid||b.length>4194304)throw Error('Use JPG, PNG, WebP, PDF ou XLSX de até 4 MB.');
}

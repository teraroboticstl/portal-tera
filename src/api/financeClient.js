export function createFinanceClient(client){
 return async(actor,action,data={})=>{
  const before=await client.auth.getUser();
  if(!actor||before.error||before.data?.user?.id!==actor)throw Error('Sua sessão mudou. Entre novamente.');
  const response=await client.rpc('portal_finance',{p_action:action,p_data:data});
  const after=await client.auth.getUser();
  if(response.error||after.error||after.data?.user?.id!==actor||response.data?.actor!==actor||response.data?.action!==action||response.data?.allowed!==true){
   if(response.error?.code==='42501')throw Error('Financeiro restrito aos Técnicos e à conta administradora autorizada.');
   if(response.error?.message?.includes('FINANCE_EXCESS_REIMBURSEMENT'))throw Error('O reembolso excede o saldo disponível deste empréstimo.');
   if(response.error?.message?.includes('FINANCE_BATCH_CHANGED'))throw Error('Os saldos ou a seleção mudaram. Nenhum novo reembolso foi registrado. Atualize os lançamentos e confira novamente o total.');
   if(response.error?.message?.includes('FINANCE_NOT_REIMBURSABLE'))throw Error('Um lançamento não está disponível para reembolso. Atualize a consulta e confira a seleção.');
   if(response.error?.message?.includes('FINANCE_STALE'))throw Error('Este registro foi atualizado. Reabra-o antes de salvar.');
   if(response.error?.message?.includes('FINANCE_REVIEW_REQUIRED'))throw Error('Este lançamento exige revisão: somente compras sem entrada e sem divisão entre caixa e empréstimo podem ser reclassificadas.');
   if(response.error?.message?.includes('FINANCE_HAS_REIMBURSEMENTS'))throw Error('Este lançamento já possui reembolsos. A classificação não pode retirar ou ocultar a dívida e os pagamentos registrados.');
   throw Error('Não foi possível confirmar a operação financeira. Atualize a consulta e tente novamente.');
  }
  return response.data;
 };
}

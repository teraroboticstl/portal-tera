export function createFinanceClient(client,rpcName='portal_finance'){
 return async(actor,action,data={})=>{
  const before=await client.auth.getUser();
  if(!actor||before.error||before.data?.user?.id!==actor)throw Error('Sua sessão mudou. Entre novamente.');
  const response=await client.rpc(rpcName,{p_action:action,p_data:data});
  const after=await client.auth.getUser();
  if(response.error||after.error||after.data?.user?.id!==actor||response.data?.actor!==actor||response.data?.action!==action||response.data?.allowed!==true){
   if(response.error?.message?.includes('FINANCE_TECHNICIAN_REQUIRED'))throw Error('Somente Técnicos aprovados podem editar registros financeiros.');
   if(response.error?.code==='42501')throw Error('Financeiro restrito aos Técnicos e à conta administradora autorizada.');
   if(response.error?.message?.includes('FINANCE_YEAR_CLOSED'))throw Error('Este exercício está fechado. A compensação deve ser registrada em um exercício aberto; os lançamentos históricos ficam preservados.');
   if(response.error?.message?.includes('FINANCE_ALREADY_CLOSED'))throw Error('Este exercício já foi encerrado. Atualize a consulta.');
   if(response.error?.message?.includes('FINANCE_CLOSE_PREVIOUS'))throw Error('Encerre primeiro os exercícios anteriores existentes no histórico.');
   if(response.error?.message?.includes('FINANCE_PENDING_REVIEW'))throw Error('Revise os registros pendentes ou confirme expressamente sua exclusão dos saldos do fechamento.');
   if(response.error?.message?.includes('FINANCE_OPENING_EXISTS'))throw Error('O próximo exercício já tem um saldo inicial. Confira a abertura existente para evitar duplicação.');
   if(response.error?.message?.includes('FINANCE_OPENING_MISMATCH'))throw Error('O saldo transportado não coincide com o encerramento anterior. A operação foi cancelada para revisão.');
   if(response.error?.message?.includes('FINANCE_OPENING_PROTECTED'))throw Error('Este saldo inicial está vinculado ao fechamento anterior e não pode ser alterado isoladamente.');
   if(response.error?.message?.includes('FINANCE_COMMITMENT_PROTECTED'))throw Error('Este lançamento está vinculado a restos a pagar ou receber. Utilize o controle de compensações para preservar o vínculo.');
   if(response.error?.message?.includes('FINANCE_EXCESS_REIMBURSEMENT'))throw Error('O reembolso excede o saldo disponível deste empréstimo.');
   if(response.error?.message?.includes('FINANCE_BATCH_CHANGED'))throw Error('Os saldos ou a seleção mudaram. Nenhum novo reembolso foi registrado. Atualize os lançamentos e confira novamente o total.');
   if(response.error?.message?.includes('FINANCE_NOT_REIMBURSABLE'))throw Error('Um lançamento não está disponível para reembolso. Atualize a consulta e confira a seleção.');
   if(response.error?.message?.includes('FINANCE_STALE'))throw Error('Este registro foi atualizado. Reabra-o antes de salvar.');
   if(response.error?.message?.includes('FINANCE_REVIEW_REQUIRED'))throw Error('Este lançamento exige revisão: somente compras sem entrada e sem divisão entre caixa e empréstimo podem ser reclassificadas.');
   if(response.error?.message?.includes('FINANCE_HAS_REIMBURSEMENTS'))throw Error('Este lançamento já possui reembolsos. A classificação não pode retirar ou ocultar a dívida e os pagamentos registrados.');
   if(response.error?.message?.includes('FINANCE_ALREADY_REIMBURSED'))throw Error('Este lançamento já foi totalmente reembolsado no portal. Revise os pagamentos registrados antes de reabrir a dívida; alterar o status não cancela um pagamento.');
   if(response.error?.message?.includes('FINANCE_REOPEN_CONFIRM_REQUIRED'))throw Error('Confirme o estorno dos reembolsos e o valor atualizado antes de reabrir a dívida.');
   if(response.error?.message?.includes('FINANCE_REOPEN_REASON_REQUIRED'))throw Error('Informe o motivo do estorno para reabrir a dívida.');
   if(response.error?.message?.includes('FINANCE_AMOUNT_BELOW_REIMBURSED'))throw Error('O valor corrigido é menor que os reembolsos válidos. Estorne primeiro as compensações incorretas antes de reduzir esse valor.');
   if(response.error?.message?.includes('FINANCE_AMOUNT_REASON_REQUIRED'))throw Error('Informe o motivo da correção do valor.');
   if(response.error?.message?.includes('FINANCE_AMOUNT_CLASSIFICATION'))throw Error('Informe um valor positivo nos campos existentes. Para mudar entre saída e dívida, use a classificação da compra.');
   if(response.error?.message?.includes('FINANCE_INVALID_AMOUNT'))throw Error('Informe valores válidos em reais, usando vírgula para os centavos.');
   if(response.error?.message?.includes('FINANCE_EXCESS_REVERSAL'))throw Error('O estorno excede o total de reembolsos válidos deste lançamento.');
   if(response.error?.message?.includes('FINANCE_REVERSAL_CHANGED'))throw Error('Os reembolsos mudaram. Reabra o estorno e confira o valor atualizado.');
   if(response.error?.message?.includes('FINANCE_REVERSAL_INVALID'))throw Error('Informe um valor positivo, um motivo e confirme o estorno.');
   if(response.error?.message?.includes('FINANCE_NOT_REVERSIBLE'))throw Error('Este lançamento não está disponível para estorno. Atualize a consulta.');
   if(response.error?.message?.includes('FINANCE_CREDITOR_REQUIRED'))throw Error('Informe o credor para registrar o valor a reembolsar.');
   throw Error('Não foi possível confirmar a operação financeira. Atualize a consulta e tente novamente.');
  }
  return response.data;
 };
}

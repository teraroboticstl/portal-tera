# Financeiro restrito do Portal Tera

A seção Financeiro do painel administrativo atende apenas Técnicos aprovados e a conta administradora verificada `teraroboticstl@gmail.com`. Outros líderes, o segundo administrador seed, Gestão-leitura, integrantes, alunos e visitantes não recebem acesso. Um Técnico sem papel administrativo acessa apenas o espaço Financeiro dentro desse endereço, sem receber os outros painéis.

## Dados e segurança

Aplicar uma vez `20261130_private_finance.sql` antes de publicar a interface. As cinco tabelas têm RLS habilitada, sem privilégios diretos para anon/authenticated. A RPC `portal_finance` verifica o papel e o e-mail confirmado no servidor em todas as operações. Não há mudanças de OAuth, credenciais, níveis, matrículas ou nos escopos do Google.

Anexos usam o upload existente do Drive institucional, na pasta privada `Portal Tera - Financeiro Restrito`, com contexto `finance` e visibilidade privada. A pasta é criada diretamente no My Drive da conta institucional para não herdar compartilhamento da raiz do site. Antes de cada envio, a API confere que apenas o proprietário tem permissão direta no Drive; qualquer compartilhamento adicional bloqueia o envio sem modificar permissões existentes. Técnicos acessam pelo portal, sem compartilhamento direto da pasta. Upload e leitura exigem autorização financeira independente de ser administrador geral. Esse contexto é avaliado antes de qualquer referência pública. Aceitam JPG, PNG, WebP, PDF e a planilha XLSX original, até 4 MB, com verificação de assinatura no servidor. Respostas privadas não são armazenadas em cache público. Arquivos são obtidos com token por requisição, nunca em URLs. Exclusão permanente de anexos financeiros pelo endpoint genérico é bloqueada. Cancelamentos preservam lançamentos, anexos e auditoria.

## Controles e cálculo

Todos os valores são inteiros em centavos. Compra com recurso particular cria saldo a reembolsar sem retirar caixa do time. Empréstimo recebido em dinheiro cria entrada e dívida. Reembolso vinculado à compra/empréstimo reduz a dívida e gera saída no ano da data do pagamento, sem cadastrar uma segunda compra. Bloqueio por registro, revisão e limite de saldo impedem sobrecompensação. Materiais/serviços recebidos sem dinheiro ficam registrados sem inventar movimentação de caixa.

Valores e datas já lançados são imutáveis na interface. Descrição, classificação, observações e controle da dívida podem ser revistos com auditoria. Correções monetárias usam cancelamento justificado e novo lançamento. Lançamento com reembolso efetivado não pode ser cancelado. Registros novos têm chave de requisição para impedir duplicação por reenvio.

Os caixas históricos são separados por ano porque incluem saldos transportados. A posição da coluna Empréstimos de exercícios anteriores não é somada automaticamente à dívida atual: pode ter sido compensada em outro ano. Técnicos podem revisar e ativar o controle individual após conferir os pagamentos. Entradas e saídas históricas preservam a convenção original, inclusive valores registrados em ambas as colunas para aportes em peças. A origem dos recursos não é presumida para as compras antigas; a classificação original permanece no centro de custo e pode ser complementada pelo Técnico.

Linhas ocultas são importadas como pendentes de validação, visíveis aos autorizados, excluídas do caixa e dos saldos a reembolsar. O botão individual de validação apresenta o efeito monetário e só então as inclui, com revisão e auditoria. Fórmulas são preservadas como texto, jamais executadas pelo portal.

## Importação privada

Executar `scripts/prepare-finance-import.py origem.xlsx destino-privado.json`, mantendo o destino fora do repositório. O conversor lê valores armazenados e fórmulas separadamente, preserva células, comentários, links, linhas ocultas e catálogos. Concilia entradas, saídas e empréstimos de cada ano com os totais do Excel, que excluem as linhas ocultas. Interrompe se houver diferenças ou valores que não correspondam a centavos inteiros.

No painel, enviar o JSON privado, conferir a prévia e confirmar a importação. A identidade SHA-256 do arquivo impede duplicação e não sobrescreve revisões posteriores. Arquivar o XLSX original no mesmo espaço restrito do Drive. Os dados brutos, nomes, valores reais e JSON privado nunca integram o Git. O histórico original pode ser obtido por consulta autorizada, independentemente das correções posteriores nos lançamentos.

Testes isolados usam apenas dados fictícios em PostgreSQL: papéis e conta administradora, acesso direto bloqueado, importação idempotente, linhas pendentes, revisão concorrente, compras particulares, aportes sem dinheiro, limite de reembolso, compensações entre exercícios, cancelamento e preservação de comprovantes. A extração real é validada em banco descartável antes da importação em produção.

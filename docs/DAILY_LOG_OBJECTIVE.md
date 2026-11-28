# Objetivo no log diário

O campo opcional **Objetivo da atividade** aparece antes de **O que foi feito**,
com orientação para explicar a finalidade e o resultado pretendido (até 3.000
caracteres). Pode ser incluído no cadastro e na edição e aparece no cartão e
nos detalhes quando preenchido. Registros e rascunhos anteriores continuam válidos.

A persistência usa o contrato estruturado já existente de `daily_logs.content`
(`portal_record_v1`), pela chave `activity_objective`. Não exige nova coluna,
migração, tabela ou associação de pessoas. O adaptador conserva o objetivo em
edições parciais e mantém autoria pela sessão e as permissões/RLS existentes.

Validação: handlers reais do formulário para criação, edição e limpeza; codec
com colunas existentes; adaptador real com autoria da sessão e edição parcial;
regressões de uploads, suíte completa, lint e build. A conferência visual em
produção não deve criar registros artificiais no histórico da equipe.

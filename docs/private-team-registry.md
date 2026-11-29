# Cadastro privado dos membros

Base desta implementação: main c19fd8527c828d38448252fb02fc2b4441785299, obtida em 29/11/2026. Não usar a cópia local antiga para publicar esta mudança.

## Escopo confirmado pelo usuário

- Técnico e a conta administradora `teraroboticstl@gmail.com`: consultar, editar, importar e vincular.
- Gestão-leitura aprovada: somente consultar, em `/AdminPanel?tab=member_registry`.
- Trainee, Membro Integrado, Membro Líder e Técnico aprovados: preencher somente lacunas da própria ficha, quando a solicitação estiver ativa.
- Os demais líderes não ganham acesso administrativo a essas fichas.
- Nenhuma matrícula, permissão, modalidade, PDI, login Google ou configuração do Drive é alterada.

## Origem e preparação

O primeiro arquivo recebido em 29/11/2026 com extensão `.xlsm` tinha 1.466 bytes e continha HTML. Ele não foi executado nem importado. O usuário reenviou um workbook Excel válido com 59 registros e 37 colunas na aba Base de Dados. Não colocar a planilha nem os JSONs com dados pessoais no Git.

O conversor `scripts/prepare-team-registry-import.py` mantém o arquivo original intacto e grava um lote privado fora do repositório. Os 37 campos mantêm os rótulos originais. São 29 campos pessoais elegíveis a autopreenchimento; observações técnicas, atribuições atuais, avaliações, tipo de matrícula e registros de saída permanecem administrativos. As 48 imagens incorporadas não foram extraídas/enviadas automaticamente. Os 92 valores de fórmulas utilizados são os resultados salvos pelo Excel, sem executar fórmulas ou macros.

Prévia somente de leitura no Supabase, em 29/11/2026: 16 correspondências seguras por e-mail; 42 sem correspondência; 1 linha com duas contas correspondentes. Portanto, 43 fichas devem permanecer sem vínculo automático. Há 13 registros sem e-mail próprio válido e dois campos de e-mail sem endereço reconhecido; esses valores são preservados e não usados para adivinhar vínculos. O cruzamento exclui e-mails de responsáveis. Esses números não comprovam importação em produção.

## Estrutura

Migração aditiva `20261129_private_team_registry.sql`: tabelas separadas dos perfis compartilhados; RLS habilitada, sem acesso direto por anon/authenticated. Apenas RPC `team_registry` é exposta a autenticados, com autorização independente por ação. Helpers privados não têm EXECUTE para usuários.

A instalação mantém a solicitação de preenchimento **desativada**, com catálogo de campos vazio. Assim, não bloqueia o acesso existente antes da validação da planilha. A ativação é explícita após importação/revisão.

Os campos são mapeados a partir das colunas reais, com label, tipo, permissão de autopreenchimento e obrigatoriedade. Não colocar observações administrativas entre os campos `self_fill`. Um cadastro pessoal não deve expor observações técnicas privadas ao próprio membro.

## Importação

1. Ler a planilha válida sem macros. Identificar cabeçalhos, linhas, e-mails próprios versus contatos de responsáveis, datas e identificadores. Confirmar divergências importantes antes de vincular.
2. Produzir JSON privado versão 1 com `fields` e até 500 `rows` por lote, até 4 MB. Valores de células são strings; datas em ISO; preservar zeros de telefone/identificadores. Nome deve ser mapeado para `full_name` quando existente.
3. `source_key` é estável, por exemplo hash do arquivo + aba + número da linha. Reenvio do mesmo arquivo não duplica fichas. Manter a mesma origem ao reprocessar.
4. Cada row tem `emails` normalizados (trim/lowercase; sem remover pontos ou sufixo `+`) e `data` somente com campos mapeados. Considerar só e-mails de identificação da pessoa para vínculo; contatos de responsáveis não são identidade do membro.
5. No painel, enviar JSON e revisar a prévia. A prévia não grava campos/fichas. Confirmar a importação; ela recalcula a correspondência dentro da transação.
6. Correspondência com exatamente uma conta de e-mail confirmado: vincular. Mais de uma conta ou e-mail compartilhado entre linhas do lote: manter sem vínculo para revisão. Nenhuma correspondência: manter cadastro não vinculado.
7. Campos não vazios existentes não são sobrescritos na importação. Divergências são devolvidas por chave para revisão. Dados importados permanecem nas fichas privadas, sem atualizar `profiles` públicos.

Exemplo com dados fictícios:

```json
{"version":1,"fields":[{"key":"full_name","label":"Nome completo","kind":"text","self_fill":true,"required":true}],"rows":[{"source_key":"synthetic-file:aba:2","emails":["member@example.test"],"data":{"full_name":"Pessoa fictícia"}}]}
```

## Vinculação e concorrência

O Técnico busca uma conta por nome/e-mail confirmado e confirma a identidade. Vínculo/unvínculo não concede acesso ao portal. Se a conta já tiver uma ficha, a tela mostra os dados existentes para revisão e exige confirmação explícita da mesclagem. A ficha da conta mantém seus dados preenchidos, recebe lacunas da ficha importada e a origem é preservada como ficha mesclada, sem exclusão física. Mapas de origem passam a apontar para a ficha canônica.

Escritas exigem revisão do registro; mesclagem também exige revisão da ficha de destino. Importações e vínculos são serializados. Alteração concorrente exige recarregar, sem sobrescrever silenciosamente. Reimportação não troca vínculos anteriores nem refaz um desvínculo deliberado.

## Preenchimento pessoal

## Identidade oficial e apresentação da ficha — 29/11/2026

A migração incremental `20261129_team_registry_official_identity.sql` mantém a foto oficial separada do avatar e dos metadados OAuth. Apenas os editores já autorizados podem gravar ou retirar essa foto, com verificação de revisão. O upload usa o Drive institucional existente, na pasta Institucional & Marketing / Fotos Oficiais dos Membros, aceita JPG/PNG/WebP de até 4 MB e verifica a assinatura do arquivo no servidor. Não altera credenciais, escopos Google, níveis ou matrículas.

Perfis vinculados usam o nome da ficha; a foto oficial tem prioridade sobre a foto Google. Sem foto oficial, permanece a foto Google; sem vínculo, permanece a identidade do login. A projeção autenticada de identidade só entrega nome, foto, status e o identificador de vínculo. A galeria pública na página Quem somos só inclui fichas com foto oficial salva e só entrega identificador da ficha, nome, foto e status. Contatos, documentos, saúde, responsáveis, e-mails e notas privadas não são publicados. A interface informa essa finalidade antes do upload. Retirar a foto da ficha remove a entrada da galeria, mas não apaga o arquivo do Drive.

Na ficha, contatos do integrante, responsáveis e documentos aparecem primeiro; Status, Salvar e Fechar ficha ficam no cabeçalho. As cores são Ativo verde, Convidado laranja, Ex Membro vermelho e Mentor azul. O valor interno `visitor` permanece compatível com os registros anteriores.

Validação desta etapa: 328 testes aprovados, sem falhas ou testes ignorados; lint aprovado e build local aprovado com configuração sintética de desenvolvimento. Os testes executam as migrações em PostgreSQL isolado e verificam escopo de edição, projeção pública sem campos privados, nomes/fotos prioritários, revisão e retirada da foto. Aplicação no Supabase realizada sem alteração dos 75 cadastros existentes.

Após ativação, membros aprovados recebem solicitação no acesso ao portal. O diálogo mostra apenas campos pessoais ausentes. Dados preenchidos são imutáveis para o membro; correções devem ser feitas por Técnico. Usuário não pode escolher outro `user_id`, consultar outras fichas ou editar campos administrativos. O aviso pode ser adiado, retornando no próximo acesso; não desconfigura os gates de recadastro/PDI já existentes.

## Verificação e publicação

### Correção de cobertura e interface

A publicação inicial da interface não concluiu a importação. Na retomada, os 59 registros foram efetivamente importados pelo painel autenticado; a ausência de fichas não era uma falha de permissão de Técnico. O botão de importação retornou 59 registros processados e a lista passou a apresentar fichas.

A migração incremental `20261129_team_registry_member_coverage.sql` cria fichas para todas as contas de membros aprovados existentes e acrescenta triggers privados nos perfis/níveis do portal para novos membros e aprovações. Nenhum trigger é instalado no Google Auth; contas de login não são criadas a partir da planilha. Os registros não vinculados são preservados. Administradores legados com access_level NULL são reconhecidos corretamente, respeitando a prioridade da restrição Gestão-leitura. As funções auxiliares e a RPC legada continuam sem EXECUTE para usuários.

Status cadastral independente do nível de acesso: Ativo, Ex Membro, Mentor e Membro Visitante. A edição é exclusiva dos mesmos Técnicos/administrador já autorizados; status não promove nem rebaixa contas. Novas fichas começam como Ativo; não se deduz automaticamente o status a partir de comentários ou função no time.

A ficha é aberta em diálogo com rolagem própria. A consulta do editor não faz polling nem recarrega por mudança de foco/conexão, evitando desmontar o formulário e perder edições. Gravações continuam a verificar a identidade, a autorização e a revisão no servidor. A lista preserva sua atualização periódica e passa a exibir totais e paginação explícita. O menu administrativo passa para a lateral no desktop e uma gaveta esquerda no mobile, mantendo as guias, a seleção e as restrições.

Executar testes de cliente, interface, PostgreSQL e lint/build. Antes de aplicar em produção, revisar a migração e confirmar o escopo de acesso a dados pessoais. Não reaplicar migrações antigas. Publicar código somente após verificar HEAD remoto e registrar commit/deployment. A importação real e a ativação dependem do reenvio da planilha válida.

Validação local em 29/11/2026: 314 testes aprovados, zero falhas, zero skipped; lint aprovado; build aprovado com ambiente sintético de desenvolvimento, sem acesso ao banco de produção. A pré-checagem de leitura no Supabase confirmou as funções `portal_access_level()` e `portal_management_reader()` e a ausência de tabela/função de cadastro com esses nomes. Esses resultados não comprovam aplicação da migração nem publicação da nova interface.

Para repetir a suíte: definir `PDI_TEST_PGLITE_MODULE` para o caminho absoluto de `node_modules/@electric-sql/pglite/dist/index.js` e executar `node --experimental-vm-modules --test --test-concurrency=1 tests/*.test.js`. A dependência PGlite é exclusivamente de desenvolvimento e só usa dados fictícios em memória. Os testes específicos verificam tabelas/helpers inacessíveis diretamente, leitura por papel, prévia sem escrita, reimportação, colisões de e-mail, autopreenchimento, revisões e mesclagem com preservação de origem.

Se for necessário suspender a funcionalidade, desativar a solicitação pelo painel e retirar a navegação da interface. Não apagar tabelas nem fichas para fazer rollback: as informações importadas devem ser preservadas.

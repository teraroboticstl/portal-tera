// Stored labels are shared by forms, filters and the audited database migration.
export const FINANCE_COST_CENTER_GROUPS=[
 [
  "Robótica e infraestrutura",
  [
   "Peças e componentes",
   "Materiais de consumo",
   "Ferramentas e equipamentos",
   "Arenas e infraestrutura",
   "Segurança e EPIs"
  ]
 ],
 [
  "Equipe e competições",
  [
   "Alimentação",
   "Viagens e hospedagem",
   "Uniformes",
   "Competições e eventos",
   "Apoio aos membros"
  ]
 ],
 [
  "Comunicação e formação",
  [
   "Comunicação e materiais promocionais",
   "Software e serviços digitais",
   "Documentação e portfólio",
   "Formação e cursos"
  ]
 ],
 [
  "Projetos e arrecadação",
  [
   "Projetos e ações sociais",
   "Campanhas e arrecadação"
  ]
 ],
 [
  "Gestão financeira",
  [
   "Recursos gerais do time",
   "Saldos de exercícios anteriores",
   "Outros / revisão"
  ]
 ]
];
export const FINANCE_COST_CENTERS=FINANCE_COST_CENTER_GROUPS.flatMap(([,values])=>values);
const aliases={
 "PECAS": "Peças e componentes",
 "CONSUMIVEIS": "Materiais de consumo",
 "FERRAMENTAS": "Ferramentas e equipamentos",
 "EQUIPAMENTOS": "Ferramentas e equipamentos",
 "ARENA": "Arenas e infraestrutura",
 "ALIMENTACAO": "Alimentação",
 "VIAGENS": "Viagens e hospedagem",
 "HOSPEDAGEM": "Viagens e hospedagem",
 "AJUDA DE CUSTO": "Apoio aos membros",
 "DECORACAO": "Comunicação e materiais promocionais",
 "BOTONS": "Comunicação e materiais promocionais",
 "LEMBRANCINHAS": "Comunicação e materiais promocionais",
 "MARKETING": "Comunicação e materiais promocionais",
 "PORTIFOLIO": "Documentação e portfólio",
 "PORTFOLIO": "Documentação e portfólio",
 "CURSOS": "Formação e cursos",
 "ACOES SOCIAIS": "Projetos e ações sociais",
 "CAMPANHAS": "Campanhas e arrecadação",
 "EMPREENDIMENTOS": "Campanhas e arrecadação",
 "DOACOES": "Recursos gerais do time",
 "PATROCINIO": "Recursos gerais do time",
 "EMPRESTIMOS": "Recursos gerais do time",
 "ANO ANTERIOR": "Saldos de exercícios anteriores",
 "DIVERSOS": "Outros / revisão",
 "PECAS E COMPONENTES": "Peças e componentes",
 "MATERIAIS DE CONSUMO": "Materiais de consumo",
 "FERRAMENTAS E EQUIPAMENTOS": "Ferramentas e equipamentos",
 "ARENAS E INFRAESTRUTURA": "Arenas e infraestrutura",
 "SEGURANCA E EPIS": "Segurança e EPIs",
 "VIAGENS E HOSPEDAGEM": "Viagens e hospedagem",
 "UNIFORMES": "Uniformes",
 "COMPETICOES E EVENTOS": "Competições e eventos",
 "APOIO AOS MEMBROS": "Apoio aos membros",
 "COMUNICACAO E MATERIAIS PROMOCIONAIS": "Comunicação e materiais promocionais",
 "SOFTWARE E SERVICOS DIGITAIS": "Software e serviços digitais",
 "DOCUMENTACAO E PORTFOLIO": "Documentação e portfólio",
 "FORMACAO E CURSOS": "Formação e cursos",
 "PROJETOS E ACOES SOCIAIS": "Projetos e ações sociais",
 "CAMPANHAS E ARRECADACAO": "Campanhas e arrecadação",
 "RECURSOS GERAIS DO TIME": "Recursos gerais do time",
 "SALDOS DE EXERCICIOS ANTERIORES": "Saldos de exercícios anteriores",
 "OUTROS / REVISAO": "Outros / revisão"
};
export function financeCostCenter(value){return aliases[String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase()]||'Outros / revisão';}

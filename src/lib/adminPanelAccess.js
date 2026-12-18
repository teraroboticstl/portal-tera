import {canShowFinance,canEditFinance} from './finance.js';
import {canShowTeamRegistry} from './teamRegistry.js';
import {isManagementReadOnly} from './accessLevels.js';

// Presentation hints only; each panel and server operation keeps its own guards.
export const ADMIN_PANEL_GROUPS=[
 ['people','Pessoas e formação','Cadastros, acesso e desenvolvimento dos integrantes.',['users','member_registry','pdis','ava']],
 ['competitions','Equipes e competições','Robôs, torneios, simuladores e temporadas.',['robots','tournament','fll_simulators','season_close']],
 ['resources','Recursos e parcerias','Finanças, patrocinadores e produtos do time.',['finance','sponsors','products']],
 ['management','Gestão e infraestrutura','Consultas de gestão, páginas e integração com o Drive.',['management_readonly','page_visibility','google_drive']],
];
export const ADMIN_PANELS=[
 ['pdis','Todos os PDIs','Consulte os planos de desenvolvimento dos membros.'],
 ['management_readonly','Gestão-leitura','Consulte registros e modalidades do time.'],
 ['member_registry','Cadastro dos membros','Fichas, contatos e trajetória dos integrantes.'],
 ['finance','Financeiro','Caixa, lançamentos, credores e gráficos financeiros.'],
 ['page_visibility','Visibilidade de Páginas','Organize as páginas disponíveis no portal.'],
 ['users','Usuários','Gerencie usuários, níveis de acesso e matrículas.'],
 ['tournament','Torneio','Configure os dados dos torneios.'],
 ['robots','Robôs','Gerencie os robôs e suas informações.'],
 ['sponsors','Patrocinadores','Atualize os patrocinadores do time.'],
 ['products','Produtos','Gerencie os produtos da TeraShop.'],
 ['fll_simulators','Simuladores FLL','Organize missões, áudios e simulações por temporada.'],
 ['ava','Cursos','Administre trilhas, conteúdos e alunos.'],
 ['season_close','Encerrar Temporada','Organize o encerramento das temporadas.'],
 ['google_drive','Google Drive','Consulte os controles da integração com o Drive.'],
];
export const isExistingAdmin=user=>!!user&&(user.role==='admin'||user.member_role==='admin'||['teraroboticstl@gmail.com','nathannovaes16@gmail.com'].includes(user.email?.toLowerCase()));
export const canEnterAdminPanel=user=>isExistingAdmin(user)||canShowFinance(user)||(isManagementReadOnly(user)&&user.status==='approved');
export function adminPanelAccess(user,key){
 if(!ADMIN_PANELS.some(([id])=>id===key)||!canEnterAdminPanel(user))return 'denied';
 if(isManagementReadOnly(user)){
  if(user.status!=='approved')return 'denied';
  return ['management_readonly','finance'].includes(key)||(key==='member_registry'&&canShowTeamRegistry(user))?'read':'denied';
 }
 // Previously this account type received the standalone Finance panel only.
 if(!isExistingAdmin(user))return key==='finance'&&canShowFinance(user)?(canEditFinance(user)?'edit':'read'):'denied';
 if(key==='finance')return canShowFinance(user)?(canEditFinance(user)?'edit':'read'):'denied';
 if(key==='member_registry')return canShowTeamRegistry(user)?'edit':'denied';
 return ['pdis','management_readonly'].includes(key)?'read':'edit';
}
export function requestedAdminPanel(search){
 const key=new URLSearchParams(search).get('tab');
 if(['fll_missions','fll_audios','fll_simulations'].includes(key))return 'fll_simulators';
 return ADMIN_PANELS.some(([id])=>id===key)?key:'home';
}

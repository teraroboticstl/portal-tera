import React, { useState, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { useNavigate, Link } from 'react-router-dom';
import { createPageUrl } from '@/utils';
import { 
  Home, LogOut, LayoutDashboard, Shield
} from 'lucide-react';
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import LoadingSpinner from '@/components/common/LoadingSpinner';

// Componentes Administrativos Modulares Reestruturados
import UsersManagement from '@/components/admin/UsersManagement';
import TournamentSettings from '@/components/admin/TournamentSettings';
import RobotsManagement from '@/components/admin/RobotsManagement';
import SponsorsManagement from '@/components/admin/SponsorsManagement';
import ProductsManagement from '@/components/admin/ProductsManagement';
import SeasonCloseManagement from '@/components/admin/SeasonCloseManagement';
import GoogleDriveTestManagement from '@/components/admin/GoogleDriveTestManagement';
import FllSimulatorsManagement from '@/components/admin/FllSimulatorsManagement';
import MemberPdis from '@/components/internal/MemberPdis';
import PageVisibilityManagement from '@/components/admin/PageVisibilityManagement';
import {ManagementRecords} from '@/components/internal/ManagementReadOnly';
import AdminSidebar from '@/components/admin/AdminSidebar';
import TeamMemberRegistry from '@/components/admin/TeamMemberRegistry';
import { canShowTeamRegistry } from '@/lib/teamRegistry';
import FinanceManagement from '@/components/admin/FinanceManagement';
import {canShowFinance} from '@/lib/finance';

// E-mail dos admins seed (bootstrap admin) - sempre autorizados
const SEED_ADMIN_EMAILS = ['teraroboticstl@gmail.com', 'nathannovaes16@gmail.com'];

// Identificadores válidos das guias do Painel Admin
const VALID_ADMIN_TABS = ['pdis','management_readonly',
  'finance',
  'member_registry',
  'users',
  'tournament',
  'robots',
  'sponsors',
  'products',
  'fll_simulators',
  'ava',
  'season_close',
  'google_drive',
  'page_visibility'
];
const DEFAULT_ADMIN_TAB = 'users';
const ADMIN_TAB_STORAGE_KEY = 'portal_tera_admin_active_tab';

/**
 * Recupera e valida a última guia ativa armazenada na sessão da aba
 */
function getInitialAdminTab() {
  const requested = new URLSearchParams(window.location.search).get('tab');
  if (['fll_missions', 'fll_audios', 'fll_simulations'].includes(requested)) return 'fll_simulators';
  if (VALID_ADMIN_TABS.includes(requested)) return requested;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const savedTab = window.sessionStorage.getItem(ADMIN_TAB_STORAGE_KEY);
      if (['fll_missions', 'fll_audios', 'fll_simulations'].includes(savedTab)) return 'fll_simulators';
      if (savedTab && VALID_ADMIN_TABS.includes(savedTab)) {
        return savedTab;
      }
    }
  } catch (err) {
    console.warn('[AdminPanel] Falha ao ler guia ativa do sessionStorage:', err);
  }
  return DEFAULT_ADMIN_TAB;
}

export default function AdminPanel() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(getInitialAdminTab);
  const navigate = useNavigate();

  const handleTabChange = (newTab) => {
    if (VALID_ADMIN_TABS.includes(newTab)) {
      setActiveTab(newTab);
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.setItem(ADMIN_TAB_STORAGE_KEY, newTab);
        }
      } catch (err) {
        console.warn('[AdminPanel] Falha ao salvar guia ativa no sessionStorage:', err);
      }
    }
  };

  useEffect(() => {
    const checkAuth = async () => {
      try {
        if (new URLSearchParams(window.location.search).get('tab') === 'projects') {
          navigate('/InternalProjects', {replace: true});
          return;
        }
        const isAuth = await base44.auth.isAuthenticated();
        if (!isAuth) {
          base44.auth.redirectToLogin(createPageUrl('AdminPanel'));
          return;
        }
        
        const userData = await base44.auth.me();
        if (!userData) {
          navigate(createPageUrl('Home'));
          return;
        }
        
        const isSeedAdmin = userData.email && SEED_ADMIN_EMAILS.includes(userData.email.toLowerCase());
        const userIsAdmin = userData.role === 'admin' || userData.member_role === 'admin' || isSeedAdmin;
        
        // Apenas administradores podem acessar
        if (!userIsAdmin && !canShowFinance(userData)) {
          navigate(createPageUrl('Home'));
          return;
        }
        
        setUser(userData);
      } catch (e) {
        navigate(createPageUrl('Home'));
      } finally {
        setLoading(false);
      }
    };
    checkAuth();
  }, [navigate]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0B0D] flex items-center justify-center">
        <LoadingSpinner text="Verificando acesso administrativo..." />
      </div>
    );
  }

  if (!user) return null;
  // A technician without an administrative role receives only Finance here.
  // Existing panels retain their previous administrative access checks.
  if(canShowFinance(user)&&user.role!=='admin'&&user.member_role!=='admin'&&!SEED_ADMIN_EMAILS.includes(user.email?.toLowerCase()))return <main className="min-h-screen bg-[#0B0B0D] p-4 text-white sm:p-8"><div className="mx-auto max-w-6xl space-y-6"><Link className="inline-block min-h-11 text-red-300 underline" to="/AreaInterna">Voltar à Área Interna</Link><FinanceManagement key={user.id} user={user}/></div></main>;

  return (
    <div className="min-h-screen bg-[#0B0B0D] text-white">
      {/* Admin Header */}
      <div className="bg-[#111217] border-b border-[#1F222B] px-4 lg:px-8 py-4">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-3">
              <Shield className="w-7 h-7 sm:w-8 sm:h-8 text-[#E10600]" />
              Painel Admin
            </h1>
            <p className="text-[#B8BDC7] text-xs sm:text-sm mt-1">
              Gerencie usuários, vitrine, robôs, parceiros, projetos e infraestrutura
            </p>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <Link to={createPageUrl('AreaInterna')}>
              <Button className="bg-[#1F222B] text-[#F5F7FA] hover:bg-[#2A2D38] border border-[#B8BDC7]/20 text-xs sm:text-sm h-8 sm:h-9">
                <LayoutDashboard className="w-3.5 h-3.5 mr-1.5" />
                Área Interna
              </Button>
            </Link>
            <Link to={createPageUrl('Home')}>
              <Button className="bg-[#1F222B] text-[#F5F7FA] hover:bg-[#2A2D38] border border-[#B8BDC7]/20 text-xs sm:text-sm h-8 sm:h-9">
                <Home className="w-3.5 h-3.5 mr-1.5" />
                Site Público
              </Button>
            </Link>
            <Button 
              onClick={() => base44.auth.logout('/')}
              className="bg-[#E10600]/10 text-[#E10600] hover:bg-[#E10600]/20 border border-[#E10600]/30 text-xs sm:text-sm h-8 sm:h-9"
            >
              <LogOut className="w-3.5 h-3.5 mr-1.5" />
              Sair
            </Button>
          </div>
        </div>
      </div>

      <div className="max-w-[1600px] mx-auto p-4 lg:p-8">
        {/* Tabs Principais */}
        <Tabs orientation="vertical" className="lg:grid lg:grid-cols-[250px_minmax(0,1fr)] lg:items-start lg:gap-6" value={(activeTab === 'member_registry' && !canShowTeamRegistry(user))||(activeTab==='finance'&&!canShowFinance(user)) ? DEFAULT_ADMIN_TAB : activeTab} onValueChange={handleTabChange} defaultValue={DEFAULT_ADMIN_TAB}>
          <AdminSidebar user={user} />
          <section className="min-w-0">
          {canShowFinance(user)&&<TabsContent value="finance"><FinanceManagement key={user.id} user={user}/></TabsContent>}
          <TabsContent value="pdis"><MemberPdis all /></TabsContent>
          <TabsContent value="management_readonly"><ManagementRecords user={user}/></TabsContent>
          {canShowTeamRegistry(user) && <TabsContent value="member_registry"><TeamMemberRegistry key={user.id} user={user}/></TabsContent>}
          <TabsContent value="page_visibility"><PageVisibilityManagement /></TabsContent>
          <TabsContent value="users">
            <UsersManagement />
          </TabsContent>
          <TabsContent value="tournament">
            <TournamentSettings />
          </TabsContent>
          <TabsContent value="robots">
            <RobotsManagement />
          </TabsContent>
          <TabsContent value="sponsors">
            <SponsorsManagement />
          </TabsContent>
          <TabsContent value="products">
            <ProductsManagement />
          </TabsContent>
          <TabsContent value="fll_simulators"><FllSimulatorsManagement user={user} /></TabsContent>
          <TabsContent value="ava"><h2 className="text-xl font-bold mb-3">Cursos</h2><p className="text-gray-400 mb-4">Trilhas, conteúdo, alunos, permissões, mentorias, progresso e comunicados.</p><Link to="/AVAAdmin"><Button>Administrar cursos</Button></Link></TabsContent>
          <TabsContent value="season_close">
            <SeasonCloseManagement />
          </TabsContent>
          <TabsContent value="google_drive">
            <GoogleDriveTestManagement user={user} />
          </TabsContent>
          </section>
        </Tabs>
      </div>
    </div>
  );
}

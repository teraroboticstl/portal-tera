import React, { useState, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { useNavigate, useLocation, Link } from 'react-router-dom';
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
import AdminPanelHome from '@/components/admin/AdminPanelHome';
import {adminPanelAccess,canEnterAdminPanel,requestedAdminPanel} from '@/lib/adminPanelAccess';
import TeamMemberRegistry from '@/components/admin/TeamMemberRegistry';
import { canShowTeamRegistry } from '@/lib/teamRegistry';
import FinanceManagement from '@/components/admin/FinanceManagement';
import {canShowFinance} from '@/lib/finance';

export default function AdminPanel() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const location = useLocation();
  const handleTabChange = newTab => {
    if(newTab==='home'||adminPanelAccess(user,newTab)!=='denied')navigate({pathname:'/AdminPanel',search:newTab==='home'?'':'?tab='+encodeURIComponent(newTab)});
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
        
        if (!canEnterAdminPanel(userData)) {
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
  const requestedTab=requestedAdminPanel(location.search);
  const activeTab=adminPanelAccess(user,requestedTab)==='denied'?'home':requestedTab;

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
              Acesse os subpainéis de administração e consulta disponíveis para sua conta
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
        {activeTab==='home'?<AdminPanelHome user={user} onSelect={handleTabChange}/>:<Tabs orientation="vertical" className="lg:grid lg:grid-cols-[250px_minmax(0,1fr)] lg:items-start lg:gap-6" value={activeTab} onValueChange={handleTabChange}>
          <AdminSidebar user={user} onHome={()=>handleTabChange('home')}/>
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
        </Tabs>}
      </div>
    </div>
  );
}

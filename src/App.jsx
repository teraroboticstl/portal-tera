import { Toaster as SonnerToaster } from 'sonner';
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import NavigationTracker from '@/lib/NavigationTracker'
import { pagesConfig } from './pages.config'
import { BrowserRouter as Router, Route, Routes, Navigate } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import SafetyCheck from './pages/SafetyCheck';
import EventGalleryPublic from './pages/EventGalleryPublic';
import InternalEventGallery from './pages/InternalEventGallery';
import TIR2026 from './pages/TIR2026';
import TIRAdmin from './pages/TIRAdmin';
import MyPDI from './pages/MyPDI';
import PortalErrorBoundary from './components/common/PortalErrorBoundary';
import InternalDemands from './pages/InternalDemands';
import TeamRegistryCompletion from './components/internal/TeamRegistryCompletion';

import InternalCADAssistant from './pages/InternalCADAssistant';
import InternalCADConfig from './pages/InternalCADConfig';
import InternalBoardDiary from './pages/InternalBoardDiary';
import InternalSeasonArchive from './pages/InternalSeasonArchive';
import ProjectDetail from './pages/ProjectDetail';
import Simuladores from './pages/Simuladores';
import {lazy,Suspense} from 'react';
const SimuladorIndustria=lazy(()=>import('./pages/SimuladorIndustria')); 
import CompetitionsOBR from './pages/CompetitionsOBR';
import InternalOBR from './pages/InternalOBR';
import InternalSocialProjects from './pages/InternalSocialProjects';
import InternalProjects from './pages/InternalProjects';
import {InternalESG} from './pages/InternalProjectsDashboard';
import InternalFLLDashboard from './pages/InternalFLLDashboard';
import InternalFLLMeetings from './pages/InternalFLLMeetings';
import InternalFLLMissions from './pages/InternalFLLMissions';
import InternalFLLInnovation from './pages/InternalFLLInnovation';
import InternalFLLCoreValues from './pages/InternalFLLCoreValues';
import InternalFLLTeam from './pages/InternalFLLTeam';
import InternalFLLTasks from './pages/InternalFLLTasks';
import InternalFLLJudgePrep from './pages/InternalFLLJudgePrep';
import InternalFLLAttachments from './pages/InternalFLLAttachments';
import KnowledgeBase from './pages/KnowledgeBase.jsx';
import InternalGuard from './components/internal/ProtectedRoute';
import PageVisibilityGate from './components/internal/PageVisibilityGate';
const FinanceiroConsulta=lazy(()=>import('./pages/FinanceiroConsulta'));
const AVA=lazy(()=>import('./pages/AVA'));
const AVAAdmin=lazy(()=>import('./pages/AVAAdmin'));
const InternalOperations=lazy(()=>import('./pages/InternalOperations'));
const InternalTeraBi=lazy(()=>import('./pages/InternalTeraBi'));
const InternalTeraBiHome=lazy(()=>import('./pages/InternalTeraBiHome'));
const TeraDataExperience=lazy(()=>import('./pages/TeraDataExperience'));

const { Pages, Layout, mainPage } = pagesConfig;
const mainPageKey = mainPage ?? Object.keys(Pages)[0];
const MainPage = mainPageKey ? Pages[mainPageKey] : <></>;

const InternalContent = ({ children, page }) => <PageVisibilityGate page={page}>{children}</PageVisibilityGate>;
const LayoutWrapper = ({ children, currentPageName }) => (currentPageName?.startsWith('Internal') || ['AreaInterna','AdminPanel','SeasonConfig'].includes(currentPageName)) ? <InternalGuard><InternalContent page={currentPageName}>{children}</InternalContent></InternalGuard> : Layout ?
  <Layout currentPageName={currentPageName}>{children}</Layout>
  : <>{children}</>;

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    }
  }

  // Render the main app
  return (
    <Routes>
      <Route path="/FinanceiroConsulta" element={<Suspense fallback={<p className="p-8 text-white">Carregando consulta…</p>}><FinanceiroConsulta/></Suspense>}/>
      <Route path="/" element={
        <LayoutWrapper currentPageName={mainPageKey}>
          <MainPage />
        </LayoutWrapper>
      } />
      <Route path="/Home" element={<Navigate to="/" replace />} />
      <Route path="/Museum" element={<Navigate to="/Memoria" replace />} />
      <Route path="/simulador-fll" element={<Navigate to="/SimuladorFLL" replace />} />
      <Route path="/fll-bioglow" element={<Navigate to="/SimuladorFLL" replace />} />
      {Object.entries(Pages).map(([path, Page]) => (
        <Route
          key={path}
          path={`/${path}`}
          element={
            <LayoutWrapper currentPageName={path}>
              <Page />
            </LayoutWrapper>
          }
        />
      ))}
      <Route path="/MyPDI" element={<MyPDI />} />
      <Route path="/InternalTeraBI" element={<LayoutWrapper currentPageName="InternalTeraBI"><Suspense fallback={<p className="p-8 text-white">Carregando TERA BI…</p>}><InternalTeraBiHome/></Suspense></LayoutWrapper>}/>
      <Route path="/TeraDataExperience" element={<LayoutWrapper currentPageName="TeraDataExperience"><Suspense fallback={<p className="p-8 text-white">Carregando experiência…</p>}><TeraDataExperience/></Suspense></LayoutWrapper>}/>
      {Object.entries({FRC:'InternalFRCScout',FTC:'InternalFTCScout',FLL:'InternalFLLDashboard'}).map(([program,page])=><Route key={program} path={`/Internal${program}BI`} element={<LayoutWrapper currentPageName={page}><Suspense fallback={<p className="p-8 text-white">Carregando TERA BI…</p>}><InternalTeraBi program={program}/></Suspense></LayoutWrapper>}/>)}
      <Route path="/InternalDemands" element={<LayoutWrapper currentPageName="InternalDemands"><InternalDemands /></LayoutWrapper>} />
      <Route path="/SafetyCheck" element={<LayoutWrapper currentPageName="SafetyCheck"><SafetyCheck /></LayoutWrapper>} />
      <Route path="/EventGalleryPublic" element={<LayoutWrapper currentPageName="EventGalleryPublic"><EventGalleryPublic /></LayoutWrapper>} />
      <Route path="/InternalEventGallery" element={<LayoutWrapper currentPageName="InternalEventGallery"><InternalEventGallery /></LayoutWrapper>} />
      <Route path="/TIR2026" element={<LayoutWrapper currentPageName="TIR2026"><TIR2026 /></LayoutWrapper>} />
      <Route path="/TIRAdmin" element={<LayoutWrapper currentPageName="TIRAdmin"><TIRAdmin /></LayoutWrapper>} />
      <Route path="/FLLScorer" element={<Navigate to="/Simuladores" replace />} />
      <Route path="/InternalCADAssistant" element={<LayoutWrapper currentPageName="InternalCADAssistant"><InternalCADAssistant /></LayoutWrapper>} />
      <Route path="/InternalCADConfig" element={<LayoutWrapper currentPageName="InternalCADConfig"><InternalCADConfig /></LayoutWrapper>} />
      <Route path="/InternalBoardDiary" element={<LayoutWrapper currentPageName="InternalBoardDiary"><InternalBoardDiary /></LayoutWrapper>} />
      <Route path="/InternalSeasonArchive" element={<LayoutWrapper currentPageName="InternalSeasonArchive"><InternalSeasonArchive /></LayoutWrapper>} />
      <Route path="/Simuladores" element={<LayoutWrapper currentPageName="Simuladores"><Simuladores /></LayoutWrapper>} />
      <Route path="/SimuladorIndustria" element={<LayoutWrapper currentPageName="SimuladorIndustria"><Suspense fallback={<p className="p-10 text-white">Carregando simulador…</p>}><SimuladorIndustria /></Suspense></LayoutWrapper>} />
      <Route path="/CompetitionsOBR" element={<LayoutWrapper currentPageName="CompetitionsOBR"><CompetitionsOBR /></LayoutWrapper>} />
      <Route path="/InternalOBR" element={<LayoutWrapper currentPageName="InternalOBR"><InternalOBR /></LayoutWrapper>} />
      <Route path="/InternalESG" element={<LayoutWrapper currentPageName="InternalESG"><InternalESG /></LayoutWrapper>} />
      <Route path="/InternalProjects" element={<LayoutWrapper currentPageName="InternalProjects"><InternalProjects /></LayoutWrapper>} />
      <Route path="/InternalOperations" element={<LayoutWrapper currentPageName="InternalOperations"><Suspense fallback={<p className="p-10 text-white">Carregando operação…</p>}><InternalOperations /></Suspense></LayoutWrapper>} />
      <Route path="/InternalSocialProjects" element={<LayoutWrapper currentPageName="InternalSocialProjects"><InternalSocialProjects /></LayoutWrapper>} />
      <Route path="/ProjectDetail" element={<LayoutWrapper currentPageName="ProjectDetail"><ProjectDetail /></LayoutWrapper>} />
      <Route path="/InternalFLLDashboard" element={<LayoutWrapper currentPageName="InternalFLLDashboard"><InternalFLLDashboard /></LayoutWrapper>} />
      <Route path="/InternalFLLMeetings" element={<LayoutWrapper currentPageName="InternalFLLMeetings"><InternalFLLMeetings /></LayoutWrapper>} />
      <Route path="/InternalFLLMissions" element={<LayoutWrapper currentPageName="InternalFLLMissions"><InternalFLLMissions /></LayoutWrapper>} />
      <Route path="/InternalFLLInnovation" element={<LayoutWrapper currentPageName="InternalFLLInnovation"><InternalFLLInnovation /></LayoutWrapper>} />
      <Route path="/InternalFLLCoreValues" element={<LayoutWrapper currentPageName="InternalFLLCoreValues"><InternalFLLCoreValues /></LayoutWrapper>} />
      <Route path="/InternalFLLTeam" element={<LayoutWrapper currentPageName="InternalFLLTeam"><InternalFLLTeam /></LayoutWrapper>} />
      <Route path="/InternalFLLTasks" element={<LayoutWrapper currentPageName="InternalFLLTasks"><InternalFLLTasks /></LayoutWrapper>} />
      <Route path="/InternalFLLJudgePrep" element={<LayoutWrapper currentPageName="InternalFLLJudgePrep"><InternalFLLJudgePrep /></LayoutWrapper>} />
      <Route path="/InternalFLLAttachments" element={<LayoutWrapper currentPageName="InternalFLLAttachments"><InternalFLLAttachments /></LayoutWrapper>} />
      <Route path="/AVA/*" element={<LayoutWrapper currentPageName="AVA"><Suspense fallback={<p className="p-10">Carregando AVA…</p>}><AVA /></Suspense></LayoutWrapper>} />
      <Route path="/AVAAdmin" element={<LayoutWrapper currentPageName="AVAAdmin"><Suspense fallback={<p className="p-10">Carregando administração…</p>}><AVAAdmin /></Suspense></LayoutWrapper>} />
      <Route path="/KnowledgeBase" element={<LayoutWrapper currentPageName="KnowledgeBase"><KnowledgeBase /></LayoutWrapper>} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};


function App() {

  return (
    <PortalErrorBoundary><AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <NavigationTracker />
          <TeamRegistryCompletion><AuthenticatedApp /></TeamRegistryCompletion>
        </Router>
        <Toaster />
        <SonnerToaster theme="dark" position="top-center" closeButton />
      </QueryClientProvider>
    </AuthProvider></PortalErrorBoundary>
  )
}

export default App

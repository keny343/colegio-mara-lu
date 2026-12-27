import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth, SESSION_STATUS } from './contexts/AuthContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { ConfirmProvider } from './contexts/ConfirmContext';
import './index.css';

import Navbar from './components/Navbar';
import SkipLink from './components/SkipLink';
import IdleLogout from './components/IdleLogout';
import ServerWarmingBanner from './components/ServerWarmingBanner';
import ErrorBoundary from './components/ErrorBoundary';
import SessionErrorScreen from './components/SessionErrorScreen';
import AppLoader from './components/AppLoader';
import Home from './pages/Home';
import Login from './pages/Login';
import InscricaoPublica from './pages/InscricaoPublica';
import AdminLayout from './layouts/AdminLayout';
import ProfessorLayout from './layouts/ProfessorLayout';
import PortalLayout from './layouts/PortalLayout';
import { podeAcederNotas, podeAcederInformacaoGeral, destinoInicial } from './utils/roles';

// Carregamento preguiçoso: cada página é baixada apenas quando é navegada.
// As páginas públicas (Home, Login, Inscrição) ficam no bundle inicial para arranque rápido.
const Portal = lazy(() => import('./pages/Portal'));
const MeusAlunos = lazy(() => import('./pages/MeusAlunos'));
const MinhasInscricoes = lazy(() => import('./pages/MinhasInscricoes'));
const Notificacoes = lazy(() => import('./pages/Notificacoes'));
const PortalMateriais = lazy(() => import('./pages/PortalMateriais'));
const PlanoCurricular = lazy(() => import('./pages/PlanoCurricular'));
const Perfil = lazy(() => import('./pages/Perfil'));
const Calendario = lazy(() => import('./pages/Calendario'));
const Mensagens = lazy(() => import('./pages/Mensagens'));
const Documentos = lazy(() => import('./pages/Documentos'));
const Faltas = lazy(() => import('./pages/Faltas'));
const ProfessorFaltas = lazy(() => import('./pages/ProfessorFaltas'));
const ProfessorJustificacoes = lazy(() => import('./pages/ProfessorJustificacoes'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const AdminInscricoes = lazy(() => import('./pages/AdminInscricoes'));
const AdminUsuarios = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AdminUsuarios })));
const AdminSeries = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AdminSeries })));
const AdminAcademico = lazy(() => import('./pages/AdminAcademico'));
const AdminAssistentesIA = lazy(() => import('./pages/AdminAssistentesIA'));
const AdminAnaliseDados = lazy(() => import('./pages/AdminAnaliseDados'));
const AdminAnoLectivo = lazy(() => import('./pages/AdminAnoLectivo'));
const AssistenteGeral = lazy(() => import('./pages/AssistenteGeral'));
const CoordenadorNotas = lazy(() => import('./pages/CoordenadorNotas'));
const ProfessorDashboard = lazy(() => import('./pages/ProfessorDashboard'));
const ProfessorMateriais = lazy(() => import('./pages/ProfessorMateriais'));
const ProfessorIntervencoes = lazy(() => import('./pages/ProfessorIntervencoes'));

function PageLoader() {
  return <AppLoader />;
}

function PerfilPortal() {
  const { user } = useAuth();
  if (!user) return <Perfil />;
  if (user.role === 'professor' && !user.curso_coordenado && !user.nivel_coordenado) {
    return <Navigate to="/professor/perfil" replace />;
  }
  if (['admin', 'coordenador', 'professor'].includes(user.role)) {
    return <Navigate to="/admin/perfil" replace />;
  }
  return <Perfil />;
}

const PrivateRoute = ({ children, adminOnly = false, staffOnly = false, professorOnly = false, notasOnly = false }) => {
  const { user, status, loading } = useAuth();
  if (loading || status === SESSION_STATUS.CHECKING) return <AppLoader />;
  if (status === SESSION_STATUS.ERROR) return <SessionErrorScreen />;
  if (!user) return <Navigate to="/login" />;
  if (notasOnly && !podeAcederNotas(user)) return <Navigate to="/portal" />;
  if (staffOnly && !podeAcederInformacaoGeral(user)) return <Navigate to="/portal" />;
  if (adminOnly && user.role !== 'admin') return <Navigate to="/portal" />;
  if (professorOnly && user.role !== 'professor') return <Navigate to="/portal" />;
  return children;
};

function AssistenteGeralRoute() {
  const { user } = useAuth();
  if (user?.role === 'professor') {
    return <ProfessorLayout><AssistenteGeral /></ProfessorLayout>;
  }
  if (user?.role === 'admin' || user?.role === 'coordenador') {
    return <AdminLayout><AssistenteGeral /></AdminLayout>;
  }
  return <PortalLayout><AssistenteGeral /></PortalLayout>;
}

const PublicRoute = ({ children }) => {
  const { user, status } = useAuth();

  if (status === SESSION_STATUS.ERROR) {
    return <SessionErrorScreen />;
  }

  if (user) {
    const destino = destinoInicial(user);

    return <Navigate to={destino} replace />;
  }

  return children;
};

// Página inicial: com sessão aberta, segue directamente para a área do perfil.
function HomeRoute() {
  const { user, status } = useAuth();
  if (status === SESSION_STATUS.CHECKING) return <AppLoader />;
  if (user) return <Navigate to={destinoInicial(user)} replace />;
  return <Home />;
}

function AppRoutes() {
  return (
    <>
      <SkipLink />
      <IdleLogout />
      <ServerWarmingBanner />
      <NavbarConditional />
      <div id="conteudo" tabIndex={-1} className="app-conteudo">
      <Suspense fallback={<PageLoader />}>
        <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
        <Route path="/inscricao" element={<InscricaoPublica />} />
        <Route path="/registro" element={<Navigate to="/inscricao" />} />

        <Route path="/portal"             element={<PrivateRoute><PortalLayout><Portal /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/perfil"      element={<PrivateRoute><PortalLayout><PerfilPortal /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/calendario"  element={<PrivateRoute><PortalLayout><Calendario /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/mensagens"   element={<PrivateRoute><PortalLayout><Mensagens /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/documentos"  element={<PrivateRoute><PortalLayout><Documentos /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/faltas"      element={<PrivateRoute><PortalLayout><Faltas /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/materiais"  element={<PrivateRoute><PortalLayout><PortalMateriais /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/plano-curricular" element={<PrivateRoute><PortalLayout><PlanoCurricular /></PortalLayout></PrivateRoute>} />

        <Route path="/portal/alunos"          element={<PrivateRoute><PortalLayout><MeusAlunos /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/alunos/novo"     element={<PrivateRoute><PortalLayout><MeusAlunos /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/inscricoes"      element={<PrivateRoute><PortalLayout><MinhasInscricoes /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/inscricoes/nova" element={<PrivateRoute><PortalLayout><MinhasInscricoes /></PortalLayout></PrivateRoute>} />
        <Route path="/portal/notificacoes"    element={<PrivateRoute><PortalLayout><Notificacoes /></PortalLayout></PrivateRoute>} />

        <Route path="/admin"            element={<PrivateRoute staffOnly><AdminLayout><AdminDashboard /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/inscricoes" element={<PrivateRoute staffOnly><AdminLayout><AdminInscricoes /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/usuarios"   element={<PrivateRoute staffOnly><AdminLayout><AdminUsuarios /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/series"     element={<PrivateRoute adminOnly><AdminLayout><AdminSeries /></AdminLayout></PrivateRoute>} />
        <Route path="/assistente" element={<PrivateRoute><AssistenteGeralRoute /></PrivateRoute>} />
        <Route path="/admin/assistentes-ia" element={<PrivateRoute adminOnly><AdminLayout><AdminAssistentesIA /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/analise-dados" element={<PrivateRoute adminOnly><AdminLayout><AdminAnaliseDados /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/ano-lectivo" element={<PrivateRoute adminOnly><AdminLayout><AdminAnoLectivo /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/academico"  element={<PrivateRoute staffOnly><AdminLayout><AdminAcademico /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/notas"      element={<PrivateRoute staffOnly notasOnly><AdminLayout><CoordenadorNotas /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/plano-curricular" element={<PrivateRoute staffOnly><AdminLayout><PlanoCurricular /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/perfil" element={<PrivateRoute staffOnly><AdminLayout><Perfil /></AdminLayout></PrivateRoute>} />
        <Route path="/admin/mensagens" element={<PrivateRoute staffOnly><AdminLayout><Mensagens /></AdminLayout></PrivateRoute>} />

        <Route path="/professor" element={<PrivateRoute professorOnly><ProfessorLayout><ProfessorDashboard /></ProfessorLayout></PrivateRoute>} />
        <Route path="/professor/notas" element={<PrivateRoute professorOnly><ProfessorLayout><CoordenadorNotas modoProfessor /></ProfessorLayout></PrivateRoute>} />
        <Route path="/professor/intervencoes" element={<PrivateRoute professorOnly><ProfessorLayout><ProfessorIntervencoes /></ProfessorLayout></PrivateRoute>} />
        <Route path="/professor/materiais" element={<PrivateRoute professorOnly><ProfessorLayout><ProfessorMateriais /></ProfessorLayout></PrivateRoute>} />
        <Route path="/professor/perfil" element={<PrivateRoute professorOnly><ProfessorLayout><Perfil /></ProfessorLayout></PrivateRoute>} />
        <Route path="/professor/justificacoes" element={<PrivateRoute professorOnly><ProfessorLayout><ProfessorJustificacoes /></ProfessorLayout></PrivateRoute>} />
        <Route path="/professor/faltas" element={<PrivateRoute professorOnly><ProfessorLayout><ProfessorFaltas /></ProfessorLayout></PrivateRoute>} />
        <Route path="/professor/plano-curricular" element={<PrivateRoute professorOnly><ProfessorLayout><PlanoCurricular /></ProfessorLayout></PrivateRoute>} />
        <Route path="/professor/mensagens" element={<PrivateRoute professorOnly><ProfessorLayout><Mensagens /></ProfessorLayout></PrivateRoute>} />
        <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </Suspense>
      </div>
    </>
  );
}

function NavbarConditional() {
  const location = useLocation();
  const { user, loading } = useAuth();
  const pathname = location.pathname;

  // A Landing Page é pública e deve manter a Navbar estável enquanto a sessão
  // é verificada. Isto elimina o efeito de aparecer/desaparecer ao recarregar.
  // Com sessão aberta, a Navbar mostra o atalho para o painel de cada perfil
  // (antes, a equipa ficava sem botões e tinha de escrever /admin no endereço).
  if (pathname === '/') return <Navbar />;

  if (loading) return null;

  const prefixosSemNavbar = ['/login', '/registro', '/inscricao', '/admin', '/professor', '/portal'];
  if (prefixosSemNavbar.some((p) => pathname.startsWith(p))) return null;
  // Com sessão, todos os perfis usam a sidebar única (AppSidebar) — a Navbar fica só no site público.
  if (user) return null;
  return <Navbar />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <NotificationProvider>
            <ConfirmProvider>
              <AppRoutes />
            </ConfirmProvider>
          </NotificationProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
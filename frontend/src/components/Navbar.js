import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import {
  Bell, LogOut, Menu, X, Home, BookOpen, Calendar, Bot,
  MessageCircle, FileText, AlertTriangle, User, Users, ClipboardList,
  School, BookMarked, LayoutDashboard
} from 'lucide-react';
import { podeEditarNotas, podeAcederInformacaoGeral, podeDesignarCoordenador, destinoInicial } from '../utils/roles';

const ALUNOLinks = [
  { to: '/portal',             label: 'Início',      icon: <Home size={16} /> },
  { to: '/assistente',          label: 'Assistente IA', icon: <Bot size={16} /> },
  { to: '/portal/faltas',      label: 'Faltas',      icon: <AlertTriangle size={16} /> },
  { to: '/portal/calendario',  label: 'Calendário',  icon: <Calendar size={16} /> },
  { to: '/portal/mensagens',   label: 'Mensagens',   icon: <MessageCircle size={16} /> },
  { to: '/portal/materiais',   label: 'Materiais',   icon: <BookOpen size={16} /> },
  { to: '/portal/plano-curricular', label: 'Plano', icon: <FileText size={16} /> },
  { to: '/portal/documentos',  label: 'Documentos',  icon: <FileText size={16} /> },
  { to: '/portal/perfil',      label: 'Perfil',      icon: <User size={16} /> },
];

const LANDING_ANCHORS = [
  { id: 'escola', label: 'A escola' },
  { id: 'cursos', label: 'Cursos' },
  { id: 'inscricao', label: 'Inscrição' },
  { id: 'contactos', label: 'Contactos' },
];

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { unreadCount: notifCount } = useNotification();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname, location.hash]);

  const handleLogout = async () => { await logout(); navigate('/'); };
  const isActive = (to) => location.pathname === to;
  const isLandingPage = location.pathname === '/';

  const scrollToSection = (id) => {
    setMenuOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const goLogin = (e) => {
    e.preventDefault();
    setMenuOpen(false);
    navigate('/login');
  };

  const buildLinks = () => {
    // Página inicial com sessão aberta: atalho directo para o painel do perfil.
    if (user && isLandingPage) {
      return [{ to: destinoInicial(user), label: 'O meu painel', icon: <LayoutDashboard size={16} />, primary: true }];
    }
    if (!user) {
      if (isLandingPage) {
        return [
          { to: '/login', label: 'Login', icon: <User size={16} />, onClick: goLogin },
          { to: '/inscricao', label: 'Inscrever', icon: <School size={16} />, primary: true },
        ];
      }
      return [
        { to: '/', label: 'Início', icon: <Home size={16} /> },
        { to: '/login', label: 'Entrar', icon: <User size={16} />, onClick: goLogin },
        { to: '/inscricao', label: 'Inscrever-se', icon: <School size={16} />, primary: true },
      ];
    }
    if (podeAcederInformacaoGeral(user)) {
      const links = [
        { to: '/admin', label: 'Dashboard', icon: <LayoutDashboard size={16} /> },
        { to: '/admin/inscricoes', label: 'Inscrições', icon: <ClipboardList size={16} /> },
      ];
      if (podeDesignarCoordenador(user)) {
        links.push({ to: '/admin/usuarios', label: user.role === 'admin' ? 'Usuários' : 'Equipa', icon: <Users size={16} /> });
      }
      if (user.role === 'admin') {
        links.push({ to: '/admin/series', label: 'Séries', icon: <School size={16} /> });
      }
      links.push({ to: '/admin/academico', label: 'Académico', icon: <BookOpen size={16} /> });
      if (podeEditarNotas(user)) {
        links.push({ to: '/admin/notas', label: 'Notas', icon: <BookMarked size={16} /> });
      }
      links.push({ to: '/admin/perfil', label: 'Perfil', icon: <User size={16} /> });
      links.push({ to: '/assistente', label: 'Assistente IA', icon: <Bot size={16} /> });
      return links;
    }
    if (user.role === 'aluno') {
      return ALUNOLinks.map(l => ({ ...l, badge: l.to === '/portal/mensagens' ? notifCount : 0 }));
    }
    if (user.role === 'professor') {
      const links = [];
      if (podeEditarNotas(user)) {
        links.push({ to: '/admin', label: 'Coordenação', icon: <LayoutDashboard size={16} /> });
        links.push({ to: '/admin/notas', label: 'Notas (coord.)', icon: <BookMarked size={16} /> });
      }
      links.push({ to: '/professor', label: 'Painel do Professor', icon: <LayoutDashboard size={16} /> });
      links.push({ to: '/professor/perfil', label: 'Perfil', icon: <User size={16} /> });
      links.push({ to: '/assistente', label: 'Assistente IA', icon: <Bot size={16} /> });
      return links;
    }
    return [
      { to: '/portal', label: 'Meu Portal', icon: <Home size={16} /> },
      { to: '/portal/alunos', label: 'Meus Alunos', icon: <Users size={16} /> },
      { to: '/portal/inscricoes', label: 'Inscrições', icon: <ClipboardList size={16} /> },
      { to: '/portal/notificacoes', label: 'Notificações', icon: <Bell size={16} />, badge: notifCount },
    ];
  };

  const links = buildLinks();

  const NavLinks = () => (
    <>
      {isLandingPage && LANDING_ANCHORS.map((a) => (
        <button
          key={a.id}
          type="button"
          className="nav-item nav-item-anchor"
          onClick={() => scrollToSection(a.id)}
        >
          <span>{a.label}</span>
        </button>
      ))}
      {links.map((link) => (
        <Link
          key={link.to}
          to={link.to}
          onClick={link.onClick}
          className={`nav-item${isActive(link.to) ? ' nav-item-active' : ''}${link.primary ? ' nav-item-primary' : ''}`}
        >
          {link.icon}
          <span>{link.label}</span>
          {link.badge > 0 && (
            <span className="nav-badge">{link.badge > 99 ? '99+' : link.badge}</span>
          )}
        </Link>
      ))}
      {user && (
        <button onClick={handleLogout} className="nav-item nav-item-logout">
          <LogOut size={16} /> <span>Sair</span>
        </button>
      )}
    </>
  );

  return (
    <nav className={`navbar${isLandingPage ? ' navbar--landing' : ''}`}>
      <Link to="/" className="navbar-logo">
        <div className="logo-icon logo-icon--mark" aria-hidden="true">
          <span>ML</span>
        </div>
        <span>Colégio Mara &amp; Lu</span>
      </Link>

      <div className="navbar-links">
        <NavLinks />
      </div>

      <button
        className="navbar-toggle"
        aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((o) => !o)}
      >
        {menuOpen ? <X size={24} /> : <Menu size={24} />}
      </button>

      {menuOpen && createPortal(
        <>
          <div
            className="navbar-overlay"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="navbar-mobile" role="dialog" aria-label="Menu de navegação">
            <NavLinks />
          </div>
        </>,
        document.body
      )}
    </nav>
  );
}

import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { LayoutDashboard, ClipboardList, BookOpen, FileUp, LogOut, FileCheck, AlertTriangle, MessageCircle, Brain, ClipboardCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { podeEditarNotas } from '../utils/roles';
import SidebarUserBlock from './SidebarUserBlock';
import MobileDrawer from './MobileDrawer';

export default function ProfessorSidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { unreadCount: notifCount } = useNotification();
  const isProfessorCoord = user?.role === 'professor' && (user?.curso_coordenado || user?.nivel_coordenado);

  const sair = () => { logout(); navigate('/'); };

  const notifBadge = notifCount > 0 && (
    <span className="admin-nav-badge">{notifCount > 99 ? '99+' : notifCount}</span>
  );

  const nav = (
    <>
      <NavLink to="/professor" end className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
        <LayoutDashboard size={18} /> Dashboard
      </NavLink>
      <NavLink to="/professor/notas" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
        <ClipboardList size={18} /> Lançar notas
      </NavLink>
      <NavLink to="/professor/intervencoes" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
        <ClipboardCheck size={18} /> Tarefas de intervenção
      </NavLink>
      <NavLink to="/professor/materiais" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
        <FileUp size={18} /> Materiais
      </NavLink>
      <NavLink to="/professor/plano-curricular" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
        <BookOpen size={18} /> Plano curricular
      </NavLink>
      <NavLink to="/professor/justificacoes" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
        <FileCheck size={18} /> Justificações
      </NavLink>
      <NavLink to="/professor/faltas" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
        <AlertTriangle size={18} /> Registar Faltas
      </NavLink>
      <NavLink to="/assistente" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
        <Brain size={18} /> Assistente Geral
      </NavLink>
      <NavLink to="/professor/mensagens" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`} style={{ position: 'relative' }}>
        <MessageCircle size={18} /> Mensagens
        {notifBadge}
      </NavLink>
      {isProfessorCoord && podeEditarNotas(user) && (
        <NavLink to="/admin/notas" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
          <BookOpen size={18} /> Notas (coord.)
        </NavLink>
      )}
      {isProfessorCoord && (
        <NavLink to="/admin" className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}>
          <LayoutDashboard size={18} /> Coordenação
        </NavLink>
      )}
    </>
  );

  return (
    <>
      <MobileDrawer ariaLabel="Menu de navegação">
        <SidebarUserBlock user={user} perfilPath="/professor/perfil" />
        {nav}
        <button type="button" className="admin-sidebar-logout mobile-drawer-logout" onClick={sair} aria-label="Sair">
          <LogOut size={18} /> Sair
        </button>
      </MobileDrawer>

      <aside className="admin-sidebar">
        <div className="admin-sidebar-brand">
          <div className="admin-sidebar-logo" aria-hidden="true">ML</div>
          <div>
            <div className="admin-sidebar-title">Colégio Mara &amp; Lu</div>
            <div className="admin-sidebar-subtitle">Painel do professor</div>
          </div>
        </div>
        <SidebarUserBlock user={user} perfilPath="/professor/perfil" />
        <nav className="admin-sidebar-nav">{nav}</nav>
        <div className="admin-sidebar-footer">
          <button type="button" className="admin-sidebar-logout" onClick={sair} aria-label="Sair">
            <LogOut size={16} /> Sair
          </button>
        </div>
      </aside>
    </>
  );
}
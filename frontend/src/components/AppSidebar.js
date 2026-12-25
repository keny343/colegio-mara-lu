import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import SidebarUserBlock from './SidebarUserBlock';
import MobileDrawer from './MobileDrawer';
import { navGroups, shellInfo } from './navConfig';
import './AdminSidebar.css';
import { LogoMarca } from './Logo';

/**
 * Sidebar única para os quatro perfis (admin, coordenador, professor, aluno/encarregado).
 * variant: 'admin' | 'professor' | 'portal'
 */
export default function AppSidebar({ variant = 'admin' }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { unreadCount } = useNotification();
  const groups = navGroups(variant, user, { notifCount: unreadCount });
  const { subtitle, perfilPath, navLabel } = shellInfo(variant, user);

  const sair = async () => {
    await logout();
    navigate('/');
  };

  const nav = groups.map((g) => (
    <div className="admin-nav-group" key={g.label} role="group" aria-label={g.label}>
      <div className="admin-nav-group-label" aria-hidden="true">{g.label}</div>
      {g.items.map((it) => (
        <NavLink
          key={it.to + it.label}
          to={it.to}
          end={it.end}
          className={({ isActive }) => `admin-navlink ${isActive ? 'active' : ''}`}
        >
          {it.icon} <span className="admin-navlink-text">{it.label}</span>
          {it.badge > 0 && (
            <span className="admin-nav-badge" aria-label={`${it.badge} por ler`}>{it.badge > 99 ? '99+' : it.badge}</span>
          )}
        </NavLink>
      ))}
    </div>
  ));

  return (
    <>
      <MobileDrawer ariaLabel="Menu de navegação">
        <SidebarUserBlock user={user} perfilPath={perfilPath} />
        {nav}
        <button type="button" className="admin-sidebar-logout mobile-drawer-logout" onClick={sair} aria-label="Sair">
          <LogOut size={18} /> Sair
        </button>
      </MobileDrawer>

      <aside className="admin-sidebar">
        <div className="admin-sidebar-brand">
          <LogoMarca size={36} className="admin-sidebar-logo" />
          <div>
            <div className="admin-sidebar-title">Colégio Mara &amp; Lu</div>
            <div className="admin-sidebar-subtitle">{subtitle}</div>
          </div>
        </div>
        <SidebarUserBlock user={user} perfilPath={perfilPath} />
        <nav className="admin-sidebar-nav" aria-label={navLabel}>{nav}</nav>
        <div className="admin-sidebar-footer">
          <button type="button" className="admin-sidebar-logout" onClick={sair} aria-label="Sair">
            <LogOut size={16} /> Sair
          </button>
        </div>
      </aside>
    </>
  );
}

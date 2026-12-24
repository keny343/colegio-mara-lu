import React from 'react';
import AppSidebar from '../components/AppSidebar';

// Portal do aluno / encarregado com o mesmo shell da equipa (sidebar + drawer no telemóvel).
export default function PortalLayout({ children }) {
  return (
    <div className="admin-shell portal-shell">
      <AppSidebar variant="portal" />
      <main className="admin-main">{children}</main>
    </div>
  );
}

import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminSidebar from './AdminSidebar';

let mockUser = null;
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser, logout: jest.fn() }) }));
jest.mock('../contexts/NotificationContext', () => ({ useNotification: () => ({ unreadCount: 0 }) }));

function renderAs(user) {
  mockUser = user;
  return render(<MemoryRouter><AdminSidebar /></MemoryRouter>);
}

describe('menu lateral da área de administração', () => {
  test('o coordenador vê o Assistente IA (Assistente Geral)', () => {
    renderAs({ role: 'coordenador', nome: 'Carlos', curso_coordenado: 'Informática' });
    const links = screen.getAllByRole('link', { name: /Assistente IA/ });
    expect(links[0]).toHaveAttribute('href', '/assistente');
    expect(screen.queryAllByRole('link', { name: /Assistentes IA/ })).toHaveLength(0);
  });

  test('o administrador vê «Assistentes IA» (os três assistentes)', () => {
    renderAs({ role: 'admin', nome: 'Ana' });
    expect(screen.getAllByRole('link', { name: /Assistentes IA/ })[0]).toHaveAttribute('href', '/admin/assistentes-ia');
  });
});

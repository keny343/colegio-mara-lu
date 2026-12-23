import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Navbar from './Navbar';

let mockUser = null;
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser, logout: jest.fn() }) }));
jest.mock('../contexts/NotificationContext', () => ({ useNotification: () => ({ unreadCount: 0 }) }));

const renderAt = (user, path = '/') => {
  mockUser = user;
  return render(<MemoryRouter initialEntries={[path]}><Navbar /></MemoryRouter>);
};

describe('Navbar na página inicial', () => {
  test('sem sessão mostra Login e Inscrever', () => {
    renderAt(null);
    expect(screen.getByText('Login')).toBeInTheDocument();
    expect(screen.getByText('Inscrever')).toBeInTheDocument();
  });

  test('com sessão da direcção mostra o atalho para o painel e Sair', () => {
    renderAt({ id: 1, role: 'admin', nome: 'Ana' });
    expect(screen.getByText('O meu painel').closest('a')).toHaveAttribute('href', '/admin');
    expect(screen.getByText('Sair')).toBeInTheDocument();
    expect(screen.queryByText('Login')).not.toBeInTheDocument();
  });

  test('o professor vai para o painel do professor; o aluno para o portal', () => {
    renderAt({ id: 2, role: 'professor' });
    expect(screen.getByText('O meu painel').closest('a')).toHaveAttribute('href', '/professor');
  });

  test('aluno com sessão vai para o portal', () => {
    renderAt({ id: 3, role: 'aluno' });
    expect(screen.getByText('O meu painel').closest('a')).toHaveAttribute('href', '/portal');
  });
});

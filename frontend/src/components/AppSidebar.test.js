import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppSidebar from './AppSidebar';
import { navGroups } from './navConfig';

let mockUser = null;
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser, logout: jest.fn() }) }));
jest.mock('../contexts/NotificationContext', () => ({ useNotification: () => ({ unreadCount: 3 }) }));

const renderAs = (user, variant) => {
  mockUser = user;
  return render(<MemoryRouter><AppSidebar variant={variant} /></MemoryRouter>);
};

test('o aluno usa a mesma sidebar, com os links do portal e o contador de mensagens', () => {
  renderAs({ role: 'aluno', nome: 'Maria' }, 'portal');
  expect(screen.getAllByRole('link', { name: /Faltas/ })[0]).toHaveAttribute('href', '/portal/faltas');
  expect(screen.getAllByRole('link', { name: /Assistente IA/ })[0]).toHaveAttribute('href', '/assistente');
  expect(screen.getAllByText('3').length).toBeGreaterThan(0);
  expect(screen.getAllByText('Portal do aluno').length).toBeGreaterThan(0);
});

test('o encarregado vê educandos e inscrições', () => {
  const g = navGroups('portal', { role: 'encarregado' });
  const links = g.flatMap((x) => x.items.map((i) => i.to));
  expect(links).toEqual(['/portal', '/portal/alunos', '/portal/inscricoes', '/portal/notificacoes']);
});

test('as permissões da equipa mantêm-se', () => {
  const to = (v, u) => navGroups(v, u).flatMap((x) => x.items.map((i) => i.to));
  expect(to('admin', { role: 'admin' })).toContain('/admin/series');
  expect(to('admin', { role: 'coordenador', curso_coordenado: 'Informática' })).not.toContain('/admin/series');
  expect(to('admin', { role: 'coordenador', curso_coordenado: 'Informática' })).toContain('/admin/plano-curricular');
  expect(to('professor', { role: 'professor' })).not.toContain('/admin');
  expect(to('professor', { role: 'professor', nivel_coordenado: 'II Ciclo' })).toContain('/admin');
});

test('grupos vazios não aparecem', () => {
  renderAs({ role: 'professor', nome: 'Domingos' }, 'professor');
  expect(screen.queryAllByRole('group', { name: 'Coordenação' })).toHaveLength(0);
  expect(screen.getAllByRole('group', { name: 'Ensino' }).length).toBeGreaterThan(0);
});

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { PageHeader, StatCard, Tabs, Badge } from './index';

test('PageHeader usa h1 e mostra subtítulo, âmbito e acções', () => {
  render(<PageHeader title="Usuários" subtitle="82 registados" meta="Âmbito: II Ciclo" actions={<button>Novo</button>} />);
  expect(screen.getByRole('heading', { level: 1, name: 'Usuários' })).toBeInTheDocument();
  expect(screen.getByText('82 registados')).toBeInTheDocument();
  expect(screen.getByText('Âmbito: II Ciclo')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Novo' })).toBeInTheDocument();
});

test('Tabs marca o separador activo e chama onChange', () => {
  const onChange = jest.fn();
  render(<Tabs label="Secções" value="a" onChange={onChange} items={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />);
  expect(screen.getByRole('tab', { name: 'A' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'B' }));
  expect(onChange).toHaveBeenCalledWith('b');
});

test('StatCard aplica tom e variante', () => {
  const { container } = render(<StatCard tone="verde" variant="quiet" value={7} label="Turmas" />);
  expect(container.firstChild).toHaveClass('stat-card', 'stat-card--verde', 'stat-card--quiet');
  expect(screen.getByText('Turmas')).toBeInTheDocument();
});

test('Badge aceita tons semânticos e antigos', () => {
  render(<><Badge tone="success">ok</Badge><Badge tone="red">não</Badge></>);
  expect(screen.getByText('ok')).toHaveClass('badge-aprovada');
  expect(screen.getByText('não')).toHaveClass('badge-rejeitada');
});

test('FormField liga o rótulo ao campo sem htmlFor e liga a mensagem de erro', () => {
  const { Input, FormField } = require('./index');
  render(<FormField label="Telefone" error="Número inválido"><Input /></FormField>);
  const campo = screen.getByLabelText('Telefone');
  expect(campo.tagName).toBe('INPUT');
  expect(campo).toHaveAttribute('aria-invalid', 'true');
  expect(campo.getAttribute('aria-describedby')).toBe(screen.getByText('Número inválido').id);
});

test('FormField respeita htmlFor e id já existentes', () => {
  const { Select, FormField } = require('./index');
  render(<FormField label="Turma" htmlFor="t1"><Select id="t1"><option>A</option></Select></FormField>);
  expect(screen.getByLabelText('Turma')).toHaveAttribute('id', 't1');
});

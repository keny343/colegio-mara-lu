import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PainelDireccao from './PainelDireccao';
import api from '../services/api';

jest.mock('../services/api', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('recharts', () => {
  const Stub = ({ children }) => <div>{children}</div>;
  return { BarChart: Stub, Bar: Stub, XAxis: Stub, YAxis: Stub, CartesianGrid: Stub, Tooltip: Stub, ResponsiveContainer: Stub };
});

describe('Painel da direcção', () => {
  test('mostra os cartões, as leituras e a tabela por turma', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: {
      generatedAt: '2026-12-22T20:00:00Z',
      cards: [{ label: 'Alunos com negativas (%)', value: 33.9 }, { label: 'Notas lançadas (%)', value: 99.9 }],
      insights: [{ type: 'finding', title: 'Turma que mais precisa de apoio', detail: '7.ª A: 5 de 10 alunos' }],
      chart: { data: [{ etiqueta: '7.ª A', valor: 50 }], title: 'Alunos com negativas por turma (%)' },
      table: { columns: [{ key: 'turma', label: 'Turma' }, { key: 'negativas_pct', label: 'Com negativas (%)' }], rows: [{ turma: '7.ª A', negativas_pct: 50 }] },
    } } });
    render(<MemoryRouter><PainelDireccao /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('33,9')).toBeInTheDocument());
    expect(screen.getByText('Turma que mais precisa de apoio:')).toBeInTheDocument();
    expect(screen.getAllByText('7.ª A').length).toBeGreaterThan(0);
    expect(api.get).toHaveBeenCalledWith('/assistants/bi/painel', expect.anything());
  });

  test('mostra um aviso simples quando não consegue calcular', async () => {
    api.get.mockRejectedValue(new Error('x'));
    render(<MemoryRouter><PainelDireccao /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Não foi possível calcular o painel neste momento.')).toBeInTheDocument());
  });
});

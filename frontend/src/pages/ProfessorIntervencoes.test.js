import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProfessorIntervencoes from './ProfessorIntervencoes';
import api from '../services/api';

jest.mock('../services/api', () => ({
  get: jest.fn(),
  patch: jest.fn(),
}));

const renderPage = () => render(
  <MemoryRouter>
    <ProfessorIntervencoes />
  </MemoryRouter>
);

const task = {
  id: 14,
  turma: '10.ª A',
  classe: 10,
  curso: 'Informática',
  disciplina: 'Matemática',
  trimestre: 1,
  periodo_code: '1PP',
  initial_pending_students: 4,
  pending_students: 4,
  status: 'open',
  executed_at: '2026-12-13T10:00:00.000Z',
};

describe('ProfessorIntervencoes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockResolvedValue({ data: { success: true, data: [task] } });
  });

  test('apresenta apenas tarefas devolvidas para o professor autenticado', async () => {
    renderPage();
    expect(await screen.findByText('10.ª A · Matemática')).toBeInTheDocument();
    expect(screen.getByText('Lançamentos em falta')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Iniciar análise/i })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/professor/intervention-tasks');
  });

  test('inicia a tarefa e actualiza o estado apresentado', async () => {
    api.patch.mockResolvedValue({ data: { success: true } });
    api.get
      .mockResolvedValueOnce({ data: { success: true, data: [task] } })
      .mockResolvedValueOnce({ data: { success: true, data: [{ ...task, status: 'in_progress' }] } });

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Iniciar análise/i }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/professor/intervention-tasks/14/start');
    });
    expect(await screen.findByRole('link', { name: /Consultar pauta e lançar notas/i })).toBeInTheDocument();
    expect(screen.getAllByText('Em análise').length).toBeGreaterThan(0);
  });

  test('não apresenta acção para concluir manualmente uma tarefa', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: [{ ...task, status: 'in_progress' }] } });
    renderPage();
    expect(await screen.findByRole('link', { name: /Consultar pauta e lançar notas/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Concluir/i })).not.toBeInTheDocument();
  });
});

import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import MonitorizacaoAutomatica from './MonitorizacaoAutomatica';
import api from '../services/api';

jest.mock('../services/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));

describe('Monitorização automática', () => {
  test('mostra o estado e faz a verificação imediata', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: {
      activo: true, intervaloDias: 7, ultimaVerificacao: '2026-12-24T07:33:00Z', proximaVerificacao: '2026-12-31T07:33:00Z',
    } } });
    api.post.mockResolvedValue({ data: { success: true, data: { executado: true, vermelhos: ['Alunos em risco alto (%)'], notificados: 2 } } });
    render(<MonitorizacaoAutomatica />);
    await waitFor(() => expect(screen.getByText(/de 7 em 7 dia/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Verificar agora' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 indicador(es) a vermelho'));
    expect(api.post).toHaveBeenCalledWith('/assistants/bi/monitorizacao/verificar', {});
  });

  test('desligada', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: { activo: false, intervaloDias: 0 } } });
    render(<MonitorizacaoAutomatica />);
    await waitFor(() => expect(screen.getByText(/desligada/)).toBeInTheDocument());
  });
});

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PainelDireccao from './PainelDireccao';
import api from '../services/api';

jest.mock('../services/api', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('recharts', () => {
  const Stub = ({ children }) => <div>{children}</div>;
  return { BarChart: Stub, Bar: Stub, LineChart: Stub, Line: Stub, XAxis: Stub, YAxis: Stub, CartesianGrid: Stub, Tooltip: Stub, ResponsiveContainer: Stub };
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

  test('semáforos, variação, prioridade de apoio, filtros e detalhe da turma', async () => {
    const { fireEvent } = require('@testing-library/react');
    const painel = { data: { success: true, data: {
      cards: [
        { label: 'Alunos com negativas (%)', value: 33.9, key: 'negativas_pct', estado: 'amarelo', meta: 'meta: até 25', variacao: -6.6, variacaoTexto: '-6,6 pp do 2.º para o 3.º trimestre', melhorSeDescer: true },
        { label: 'Alunos em risco alto (%)', value: 16.1, key: 'risco_alto_pct', estado: 'vermelho', meta: 'meta: até 10' },
      ],
      filtros: { descricao: '', opcoes: { classes: [7, 9], cursos: [{ id: 1, nome: 'Informática' }] } },
      evolucao: [{ trimestre: 1, alunos: 60, com_negativas_pct: 40 }, { trimestre: 2, alunos: 60, com_negativas_pct: 42 }],
      riscoAlto: [{ matricula_id: 9, aluno: 'Maria Cassoma', turma: '7.ª A', indice: 80, motivos: '4 negativa(s)' }],
      table: { columns: [{ key: 'turma', label: 'Turma' }], rows: [{ turma: '7.ª A', turma_id: 16 }] },
    } } };
    api.get.mockImplementation((url) => {
      if (url.includes('/turmas/16/alunos')) {
        return Promise.resolve({ data: { data: { turma: '7.ª A', alunos: [{ matricula_id: 9, aluno: 'Maria Cassoma', media_geral: 7.5, escala_maxima: 20, negativas: 4, indice: 80, nivel: 'alto', motivos: '4 negativa(s)' }] } } });
      }
      if (url.includes('/seguimento')) return Promise.resolve({ data: { data: { decisoes: [], resumo: { total: 0 } } } });
      return Promise.resolve(painel);
    });
    render(<MemoryRouter><PainelDireccao /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/Perto da meta · meta: até 25/)).toBeInTheDocument());
    expect(screen.getByText(/Fora da meta · meta: até 10/)).toBeInTheDocument();
    expect(screen.getByText(/-6,6 pp do 2.º para o 3.º trimestre/)).toBeInTheDocument();
    expect(screen.getByText('Prioridade de apoio (índice de risco alto)')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Classe'), { target: { value: '9' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/assistants/bi/painel', expect.objectContaining({ params: { classe: '9' } })));

    fireEvent.click(screen.getAllByText('7.ª A').find((el) => el.tagName === 'TD'));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Alunos da turma 7.ª A' })).toBeInTheDocument());
    expect(await screen.findByText('7,5 / 20')).toBeInTheDocument();
  });

  test('mostra um aviso simples quando não consegue calcular', async () => {
    api.get.mockRejectedValue(new Error('x'));
    render(<MemoryRouter><PainelDireccao /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Não foi possível calcular o painel neste momento.')).toBeInTheDocument());
  });
});

describe('Alertas com confirmação', () => {
  const AlertasDecisao = require('./AlertasDecisao').default;
  const { fireEvent } = require('@testing-library/react');

  test('prepara, mostra e só envia depois de confirmar', async () => {
    api.post = jest.fn()
      .mockResolvedValueOnce({ data: { data: { total: 2, novos: 1, alertas: [
        { usuario_id: 1, tipo: 'risco', destinatario: 'Esperança Mateus', perfil: 'professor', titulo: '5 aluno(s) com negativas', mensagem: '7.ª A…' },
        { usuario_id: 2, tipo: 'notas', destinatario: 'Domingos Teixeira', perfil: 'professor', titulo: 'Notas por lançar', mensagem: 'LP…', repetido: true },
      ] } } })
      .mockResolvedValueOnce({ data: { data: { enviados: 1, ignorados: 1 } } });
    render(<AlertasDecisao />);
    fireEvent.click(screen.getByRole('button', { name: /Preparar alertas/ }));
    await waitFor(() => expect(screen.getByText('Esperança Mateus')).toBeInTheDocument());
    expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar 1 alerta(s)' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 alerta(s) enviados; 1 já tinham sido enviados'));
    expect(api.post).toHaveBeenLastCalledWith('/assistants/bi/alerts/send', { confirmar: true });
  });
});

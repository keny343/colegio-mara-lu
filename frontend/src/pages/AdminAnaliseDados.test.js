import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AdminAnaliseDados from './AdminAnaliseDados';
import api from '../services/api';

jest.mock('../services/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('recharts', () => {
  const Stub = ({ children }) => <div>{children}</div>;
  return new Proxy({}, { get: () => Stub });
});

const estatistica = {
  data: { success: true, data: {
    cards: [{ label: 'Média (% da escala)', value: 62 }, { label: 'Desvio padrão (pp)', value: 12 }],
    insufficientData: false,
    extra: {
      unidade: '% da escala', geral: { media: 62, mediana: 63.7, desvio_padrao: 12 },
      distribuicao: [{ faixa: 'bom', etiqueta: 'Bom', alunos: 3 }],
      por_classe: [{ id: 7, nome: '7.ª classe', n: 10, media: 62, mediana: 60, desvio_padrao: 15 }],
      por_turma: [{ id: 1, nome: '7.ª A', n: 10, media: 62, mediana: 60, desvio_padrao: 19, minimo: 30, maximo: 90, com_negativas_pct: 50, heterogenea: true }],
      por_disciplina: [{ nome: 'Matemática', n: 10, media: 55, desvio_padrao: 13, negativas_pct: 25 }],
    },
  } },
};

test('mostra a estatística e marca turmas heterogéneas; os separadores são navegáveis', async () => {
  api.get.mockImplementation((url) => (url.endsWith('/estatistica') ? Promise.resolve(estatistica) : Promise.resolve({ data: { success: true, data: { decisoes: [], global: null } } })));
  render(<AdminAnaliseDados />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Análise de dados' })).toBeInTheDocument();
  expect((await screen.findAllByText('heterogénea')).length).toBeGreaterThan(0);
  expect(screen.getAllByRole('option', { name: '7.ª classe' }).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('tab', { name: /Impacto das decisões/ }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/assistants/bi/analise/impacto', expect.anything()));
  expect(await screen.findByText(/Ainda não foram enviados alertas de risco/)).toBeInTheDocument();
});

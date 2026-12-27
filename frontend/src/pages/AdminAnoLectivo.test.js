import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AdminAnoLectivo from './AdminAnoLectivo';
import api from '../services/api';
import { useMotivo, enviarComMotivo } from '../components/MotivoModal';

jest.mock('../services/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), put: jest.fn() } }));

const calendario = {
  data: {
    ano_letivo: 2026, definido: true, anos: [2026],
    trimestres: [
      { trimestre: 1, data_inicio: '2026-02-02', data_fim: '2026-04-30', prazo_notas: '2026-05-08', a_decorrer: false, prazo_terminado: true },
      { trimestre: 2, data_inicio: '2026-05-11', data_fim: '2026-08-14', prazo_notas: null, a_decorrer: false, prazo_terminado: false },
      { trimestre: 3, data_inicio: '2026-09-01', data_fim: '2026-12-04', prazo_notas: null, a_decorrer: true, prazo_terminado: false },
    ],
  },
};
const linha = (t, extra = {}) => ({ trimestre: t, nome: t === 4 ? 'pauta final' : `${t}.º trimestre`, fechada: false, notas_em_falta: 0, prazo_terminado: false, ...extra });
const pautas = {
  data: {
    ano_letivo: 2026, anos: [2026],
    turmas: [{ id: 16, nome: '7.ª A', serie_classe: 7, curso: null, trimestres: [linha(1, { fechada: true }), linha(2, { prazo_terminado: true }), linha(3, { notas_em_falta: 4 }), linha(4)] }],
  },
};
const transicao = {
  data: {
    ano_letivo: 2026, ano_destino: 2027, anos: [2026],
    resumo: { transita: 1, repete: 1, conclui: 0, escolher_curso: 0, pendente: 1, feita: 0 },
    turmas_destino: [{ id: 21, nome: '8.ª A', serie_classe: 8, alunos: 0 }, { id: 22, nome: '7.ª A', serie_classe: 7, alunos: 0 }],
    turmas: [{
      id: 16, nome: '7.ª A', serie_classe: 7, curso: null, pauta_final_fechada: true,
      alunos: [
        { matricula_id: 1, aluno_nome: 'Ana', accao: 'transita', turma_destino_id: 21, turmas_possiveis: [21] },
        { matricula_id: 2, aluno_nome: 'Beto', accao: 'repete', turma_destino_id: 22, turmas_possiveis: [22] },
        { matricula_id: 3, aluno_nome: 'Carla', accao: 'pendente', motivo: 'Recurso por lançar.' },
      ],
    }],
  },
};

beforeEach(() => {
  api.get.mockImplementation((url) => {
    if (url === '/staff/calendario') return Promise.resolve(calendario);
    if (url === '/admin/pautas-estado') return Promise.resolve(pautas);
    if (url === '/admin/transicao') return Promise.resolve(transicao);
    return Promise.reject(new Error(url));
  });
  api.put.mockResolvedValue({ data: { message: 'Calendário escolar guardado.' } });
  api.post.mockResolvedValue({ data: { message: 'Transição aplicada: 1 transitaram, 1 repetem a classe e 0 concluíram.', recusados: [] } });
});

test('calendário: mostra as datas e guarda os três trimestres', async () => {
  render(<AdminAnoLectivo />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Ano lectivo' })).toBeInTheDocument();
  expect(await screen.findByText('A decorrer')).toBeInTheDocument();
  expect(screen.getAllByLabelText('Início *')[0]).toHaveValue('2026-02-02');
  fireEvent.click(screen.getByRole('button', { name: /Guardar calendário/ }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/admin/calendario', expect.objectContaining({
    ano_letivo: 2026,
    trimestres: expect.arrayContaining([expect.objectContaining({ trimestre: 2, prazo_notas: null })]),
  })));
});

test('pautas: estado por turma e botão de fechar só onde faz sentido', async () => {
  render(<AdminAnoLectivo />);
  fireEvent.click(await screen.findByRole('tab', { name: /Fecho de pautas/ }));
  expect(await screen.findByText('Aberta · fora de prazo')).toBeInTheDocument();
  expect(screen.getByText('4 por lançar')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reabrir pauta do 1.º trimestre de 7.ª A' })).toBeInTheDocument();
  // A pauta final só fecha depois dos três trimestres.
  expect(screen.queryByRole('button', { name: 'Fechar pauta final de 7.ª A' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Fechar pauta do 2.º trimestre de 7.ª A' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Fechar pauta' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/staff/turmas/16/pauta-fecho', { trimestre: 2, accao: 'fechar', motivo: undefined }));
});

test('transição: proposta por aluno e envio só dos aplicáveis', async () => {
  render(<AdminAnoLectivo />);
  fireEvent.click(await screen.findByRole('tab', { name: /Transição de ano/ }));
  expect(await screen.findByText('Recurso por lançar.')).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'Incluir Carla' })).toBeDisabled();
  expect(await screen.findByText('2 aluno(s) seleccionado(s)')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Aplicar transição/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Aplicar' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/transicao', {
    ano_letivo: 2026,
    itens: [{ matricula_id: 1, turma_destino_id: 21 }, { matricula_id: 2, turma_destino_id: 22 }],
  }));
});

test('enviarComMotivo pede o motivo quando o servidor o exige e repete o pedido', async () => {
  const post = jest.fn()
    .mockRejectedValueOnce({ response: { data: { code: 'MOTIVO_OBRIGATORIO', message: 'Indique o motivo.' } } })
    .mockResolvedValueOnce({ data: { accao: 'alteracao' } });
  const pedir = jest.fn().mockResolvedValue('Erro de digitação');
  const r = await enviarComMotivo({ post }, '/staff/notas', { nota: 12 }, pedir);
  expect(r.data.accao).toBe('alteracao');
  expect(post).toHaveBeenLastCalledWith('/staff/notas', { nota: 12, motivo: 'Erro de digitação' });

  const post2 = jest.fn().mockRejectedValue({ response: { data: { code: 'MOTIVO_OBRIGATORIO', message: 'x' } } });
  await expect(enviarComMotivo({ post: post2 }, '/u', {}, jest.fn().mockResolvedValue(null))).rejects.toMatchObject({ cancelado: true });
});

function Teste({ onMotivo }) {
  const [modal, pedir] = useMotivo();
  return (
    <>
      <button type="button" onClick={async () => onMotivo(await pedir({ titulo: 'Reabrir' }))}>Abrir</button>
      {modal}
    </>
  );
}

test('a janela do motivo exige pelo menos 5 caracteres', async () => {
  const onMotivo = jest.fn();
  render(<Teste onMotivo={onMotivo} />);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
  expect(await screen.findByText('Escreva pelo menos 5 caracteres.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: 'Correcção da pauta' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
  await waitFor(() => expect(onMotivo).toHaveBeenCalledWith('Correcção da pauta'));
});

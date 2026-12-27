jest.mock('../src/config/database', () => {
  const conn = { beginTransaction: jest.fn(), commit: jest.fn(), rollback: jest.fn(() => Promise.resolve()), release: jest.fn(), query: jest.fn() };
  return { query: jest.fn(), getConnection: jest.fn(async () => conn), __conn: conn };
});
jest.mock('../src/utils/ensureGestaoSchema', () => ({ ensureGestaoSchema: jest.fn(async () => {}) }));

const db = require('../src/config/database');
const { gravarNota, NotaErro } = require('../src/services/notasRegisto');

const conn = db.__conn;
const base = { matriculaId: 1, disciplinaId: 2, periodo: '1PT', turmaId: 9, usuarioId: 5 };

/** Respostas do db.query por ordem: eventos da pauta, nota existente. */
function preparar({ eventos = [], existente = [] }) {
  db.query.mockReset();
  conn.query.mockReset();
  db.query.mockResolvedValueOnce([eventos]).mockResolvedValueOnce([existente]);
  conn.query.mockResolvedValue([{ insertId: 77 }]);
}

describe('gravarNota', () => {
  test('primeiro lançamento grava a nota e o histórico, sem motivo', async () => {
    preparar({});
    const r = await gravarNota({ ...base, nota: 14, gravarProfessor: true });
    expect(r).toEqual({ accao: 'lancamento', anterior: null });
    expect(conn.query.mock.calls[0][0]).toMatch(/INSERT INTO notas .*professor_id/);
    const hist = conn.query.mock.calls[1];
    expect(hist[0]).toMatch(/INSERT INTO notas_historico/);
    expect(hist[1]).toEqual([77, 1, 2, '1PT', null, 14, 'lancamento', null, 5]);
    expect(conn.commit).toHaveBeenCalled();
  });

  test('alterar sem motivo é recusado e nada é gravado', async () => {
    preparar({ existente: [{ id: 3, nota: '12.00' }] });
    await expect(gravarNota({ ...base, nota: 15 })).rejects.toMatchObject({ status: 400, code: 'MOTIVO_OBRIGATORIO' });
    expect(conn.query).not.toHaveBeenCalled();
  });

  test('alterar com motivo guarda o valor anterior e o motivo', async () => {
    preparar({ existente: [{ id: 3, nota: '12.00' }] });
    const r = await gravarNota({ ...base, nota: 15, motivo: 'Erro de digitação' });
    expect(r).toEqual({ accao: 'alteracao', anterior: 12 });
    expect(conn.query.mock.calls[0][0]).toMatch(/UPDATE notas SET nota/);
    expect(conn.query.mock.calls[1][1]).toEqual([3, 1, 2, '1PT', '12.00', 15, 'alteracao', 'Erro de digitação', 5]);
  });

  test('o mesmo valor não altera nada', async () => {
    preparar({ existente: [{ id: 3, nota: '15.00' }] });
    expect(await gravarNota({ ...base, nota: 15 })).toEqual({ accao: 'sem_alteracao', anterior: 15 });
    expect(conn.query).not.toHaveBeenCalled();
  });

  test('pauta do trimestre fechada bloqueia o lançamento', async () => {
    preparar({ eventos: [{ id: 1, turma_id: 9, trimestre: 1, accao: 'fechar', criado_em: '2026-12-16' }] });
    const erro = await gravarNota({ ...base, nota: 15 }).catch((e) => e);
    expect(erro).toBeInstanceOf(NotaErro);
    expect(erro).toMatchObject({ status: 409, code: 'PAUTA_FECHADA' });
    expect(erro.message).toMatch(/1\.º trimestre/);
  });

  test('pauta final fechada bloqueia o recurso', async () => {
    preparar({ eventos: [{ id: 1, turma_id: 9, trimestre: 4, accao: 'fechar', criado_em: '2027-07-30' }] });
    await expect(gravarNota({ ...base, periodo: 'REC', nota: 11 })).rejects.toMatchObject({ code: 'PAUTA_FECHADA' });
  });

  test('erro a meio desfaz a transacção', async () => {
    preparar({});
    conn.query.mockReset();
    conn.query.mockResolvedValueOnce([{ insertId: 1 }]).mockRejectedValueOnce(new Error('falhou'));
    await expect(gravarNota({ ...base, nota: 10 })).rejects.toThrow('falhou');
    expect(conn.rollback).toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalled();
  });
});

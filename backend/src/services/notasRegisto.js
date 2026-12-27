/**
 * Gravação de notas com histórico e respeito pelo fecho de pautas.
 *
 * Todas as rotas que lançam ou alteram notas (trimestres, recurso, exame/defesa e
 * 2.ª chamada) passam por aqui, para que:
 *  - cada lançamento e cada alteração fiquem em notas_historico (valor anterior, novo, quem, motivo);
 *  - uma alteração de uma nota já lançada exija motivo;
 *  - uma nota de um trimestre (ou da pauta final) fechado não possa ser lançada nem alterada.
 */
const db = require('../config/database');
const { ensureGestaoSchema } = require('../utils/ensureGestaoSchema');
const {
  estadoPautas, periodoBloqueado, validarMotivo, mesmaNota, PAUTA_DE, maiuscula,
} = require('../utils/gestaoRules');

class NotaErro extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Estado das pautas de uma turma (fechadas ou abertas), a partir dos eventos. */
async function estadoPautasTurma(turmaId, conn = db) {
  await ensureGestaoSchema();
  const [eventos] = await conn.query(
    `SELECT e.id, e.turma_id, e.trimestre, e.accao, e.motivo, e.criado_em, u.nome AS usuario_nome
       FROM pauta_eventos e LEFT JOIN usuarios u ON u.id = e.usuario_id
      WHERE e.turma_id = ? ORDER BY e.criado_em, e.id`,
    [turmaId]
  );
  return estadoPautas(eventos);
}

/** Lança erro 409 se a pauta do trimestre do período (ou a pauta final) estiver fechada. */
async function exigirPautaAberta(turmaId, periodo, conn = db) {
  const estado = await estadoPautasTurma(turmaId, conn);
  const b = periodoBloqueado(estado, turmaId, periodo);
  if (b.bloqueado) {
    throw new NotaErro(409, 'PAUTA_FECHADA',
      `${maiuscula(PAUTA_DE[b.trimestre])} desta turma está fechada. Peça ao administrador para a reabrir.`);
  }
}

/**
 * Lança ou altera uma nota.
 * @param {object} p
 * @param {number} p.matriculaId
 * @param {number} p.disciplinaId
 * @param {string} p.periodo
 * @param {number} p.nota           valor já validado
 * @param {number} p.turmaId
 * @param {number} p.usuarioId      quem lança
 * @param {string} [p.motivo]       obrigatório numa alteração
 * @param {boolean} [p.gravarProfessor]  guarda professor_id na nota (lançamento por trimestre)
 * @returns {Promise<{accao: 'lancamento'|'alteracao'|'sem_alteracao', anterior: number|null}>}
 */
async function gravarNota({ matriculaId, disciplinaId, periodo, nota, turmaId, usuarioId, motivo, gravarProfessor = false }) {
  await ensureGestaoSchema();
  await exigirPautaAberta(turmaId, periodo);

  const [existente] = await db.query(
    'SELECT id, nota FROM notas WHERE matricula_id = ? AND disciplina_id = ? AND periodo = ? LIMIT 1',
    [matriculaId, disciplinaId, periodo]
  );
  const actual = existente[0] || null;

  if (actual && mesmaNota(actual.nota, nota)) {
    return { accao: 'sem_alteracao', anterior: Number(actual.nota) };
  }

  let motivoFinal = null;
  if (actual) {
    const m = validarMotivo(motivo);
    if (!m.ok) {
      throw new NotaErro(400, 'MOTIVO_OBRIGATORIO',
        `Esta nota já foi lançada (${Number(actual.nota)}). Para a alterar, ${m.message.charAt(0).toLowerCase()}${m.message.slice(1)}`);
    }
    motivoFinal = m.value;
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    let notaId;
    if (actual) {
      notaId = actual.id;
      if (gravarProfessor) {
        await conn.query(
          'UPDATE notas SET nota = ?, professor_id = ?, data_lancamento = CURRENT_TIMESTAMP WHERE id = ?',
          [nota, usuarioId, actual.id]
        );
      } else {
        await conn.query('UPDATE notas SET nota = ?, data_lancamento = NOW() WHERE id = ?', [nota, actual.id]);
      }
    } else if (gravarProfessor) {
      const [r] = await conn.query(
        'INSERT INTO notas (matricula_id, disciplina_id, periodo, nota, professor_id) VALUES (?,?,?,?,?)',
        [matriculaId, disciplinaId, periodo, nota, usuarioId]
      );
      notaId = r.insertId;
    } else {
      const [r] = await conn.query(
        'INSERT INTO notas (matricula_id, disciplina_id, periodo, nota, data_lancamento) VALUES (?,?,?,?, NOW())',
        [matriculaId, disciplinaId, periodo, nota]
      );
      notaId = r.insertId;
    }
    await conn.query(
      `INSERT INTO notas_historico
         (nota_id, matricula_id, disciplina_id, periodo, nota_anterior, nota_nova, accao, motivo, usuario_id)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [notaId, matriculaId, disciplinaId, periodo, actual ? actual.nota : null, nota,
        actual ? 'alteracao' : 'lancamento', motivoFinal, usuarioId]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
  return { accao: actual ? 'alteracao' : 'lancamento', anterior: actual ? Number(actual.nota) : null };
}

/** Resposta HTTP para um NotaErro (ou null se o erro for outro). */
function respostaErroNota(res, err) {
  if (err instanceof NotaErro) return res.status(err.status).json({ message: err.message, code: err.code });
  return null;
}

module.exports = { gravarNota, exigirPautaAberta, estadoPautasTurma, respostaErroNota, NotaErro };

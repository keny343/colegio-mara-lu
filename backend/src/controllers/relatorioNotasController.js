const db = require('../config/database');
const {
  podeAcederNotas, coordenadorPodeGerirTurma, turmaVisivelParaNotas,
  PERIODOS_VALIDOS, LABELS_PERIODOS, limitesNota, normalizarPeriodoKey, mediaPeriodos,
  periodosCompletos,
} = require('../utils/academicoRules');
const { ensureNotasPeriodosSchema } = require('../utils/ensureNotasSchema');

const notaMinima = (serieClasse) => {
  const s = Number(serieClasse);
  return s >= 1 && s <= 6 ? 5 : 10;
};
const media = (valores) => {
  const nums = valores.filter((v) => v != null).map(Number).filter((n) => !Number.isNaN(n));
  if (!nums.length) return null;
  return (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1);
};

/**
 * Relatório de notas por turma.
 * Query: disciplina_id (opcional) — se omitido, relatório geral das disciplinas permitidas.
 *
 * Permissões:
 * - admin: todas as disciplinas da turma (ou uma específica)
 * - coordenador: só turmas do seu âmbito; todas as disciplinas dessas turmas
 * - professor: só disciplinas que leciona na turma
 */
const relatorioNotasTurma = async (req, res) => {
  try {
    await ensureNotasPeriodosSchema();
    if (!podeAcederNotas(req.user)) {
      return res.status(403).json({ message: 'Sem permissão para consultar notas.' });
    }

    const turmaId = req.params.turma_id;
    const disciplinaParam = req.query.disciplina_id;
    const disciplinaId = disciplinaParam == null || disciplinaParam === '' ? null : Number(disciplinaParam);
    if (disciplinaId !== null && (!Number.isInteger(disciplinaId) || disciplinaId <= 0)) {
      return res.status(400).json({ message: 'Disciplina inválida.' });
    }

    const [[turma]] = await db.query(
      `SELECT t.*, c.nome AS curso_nome
         FROM turmas t LEFT JOIN cursos c ON t.curso_id = c.id
        WHERE t.id = ?`,
      [turmaId]
    );
    if (!turma) return res.status(404).json({ message: 'Turma não encontrada.' });

    const [lecionadasRows] = await db.query(
      'SELECT DISTINCT turma_id FROM turma_professores WHERE professor_id = ?',
      [req.user.id]
    );
    const lecionadas = new Set(lecionadasRows.map((r) => Number(r.turma_id)));
    if (!turmaVisivelParaNotas(req.user, turma, lecionadas)) {
      return res.status(403).json({ message: 'Não tem acesso a esta turma.' });
    }

    const veTodasDisciplinas = req.user.role === 'admin' || coordenadorPodeGerirTurma(req.user, turma);
    const paramsDisc = [turmaId];
    let filtroProfessor = '';
    if (!veTodasDisciplinas) {
      filtroProfessor = 'AND tp.professor_id = ?';
      paramsDisc.push(req.user.id);
    }

    let [disciplinas] = await db.query(
      `SELECT DISTINCT d.id, d.nome
         FROM turma_professores tp
         JOIN disciplinas d ON tp.disciplina_id = d.id
        WHERE tp.turma_id = ? ${filtroProfessor}
        ORDER BY d.nome`,
      paramsDisc
    );

    if (disciplinaId !== null) {
      const permitida = disciplinas.some((d) => Number(d.id) === disciplinaId);
      if (!permitida) {
        // Admin: permite disciplina existente mesmo sem professor atribuído (lançamento directo).
        if (req.user.role === 'admin') {
          const [[disc]] = await db.query(
            'SELECT id, nome FROM disciplinas WHERE id = ? AND ativo = 1 LIMIT 1',
            [disciplinaId]
          );
          if (!disc) {
            return res.status(404).json({ message: 'Disciplina não encontrada.' });
          }
          disciplinas = [disc];
        } else if (veTodasDisciplinas) {
          return res.status(403).json({
            message: 'Esta disciplina não está atribuída a esta turma da sua coordenação.',
          });
        } else {
          return res.status(403).json({
            message: 'Só pode gerar o relatório das disciplinas que leciona nesta turma.',
          });
        }
      } else {
        disciplinas = disciplinas.filter((d) => Number(d.id) === disciplinaId);
      }
    }

    // Só há "disciplina seleccionada" quando o pedido filtrou por disciplina.
    const disciplinaSelecionada = disciplinaId !== null && disciplinas.length === 1 ? disciplinas[0] : null;

    const [alunos] = await db.query(
      `SELECT m.id AS matricula_id, a.id AS aluno_id, a.nome AS aluno_nome
         FROM matriculas m
         JOIN alunos a ON m.aluno_id = a.id
        WHERE m.turma_id = ? AND m.status IN ('ativa', 'concluida')
        ORDER BY a.nome`,
      [turmaId]
    );

    const cabecalho = {
      id: turma.id, nome: turma.nome, serie_classe: turma.serie_classe,
      curso_nome: turma.curso_nome || null, ano_letivo: turma.ano_letivo, turno: turma.turno || null,
    };
    const limites = limitesNota(turma.serie_classe);
    const minimo = notaMinima(turma.serie_classe);
    const periodos = PERIODOS_VALIDOS.map((key) => ({ key, label: LABELS_PERIODOS[key] || key }));

    if (!disciplinas.length || !alunos.length) {
      return res.json({
        turma: cabecalho, limites, nota_minima: minimo, periodos, disciplinas,
        disciplina_selecionada: disciplinaSelecionada, alunos: [],
        gerado_em: new Date().toISOString(),
      });
    }

    const [notas] = await db.query(
      `SELECT matricula_id, disciplina_id, periodo, nota
         FROM notas
        WHERE matricula_id IN (?) AND disciplina_id IN (?)`,
      [alunos.map((a) => a.matricula_id), disciplinas.map((d) => d.id)]
    );

    const porAlunoDisc = new Map();
    for (const r of notas) {
      const key = normalizarPeriodoKey(r.periodo);
      if (!PERIODOS_VALIDOS.includes(key)) continue;
      const k = `${r.matricula_id}-${r.disciplina_id}`;
      if (!porAlunoDisc.has(k)) porAlunoDisc.set(k, {});
      porAlunoDisc.get(k)[key] = r.nota == null ? null : Number(r.nota);
    }

    const lista = alunos.map((a) => {
      const discAluno = disciplinas.map((d) => {
        const p = porAlunoDisc.get(`${a.matricula_id}-${d.id}`) || {};
        const mediaAnual = mediaPeriodos(p);
        return {
          disciplina_id: d.id, periodos: p, media: mediaAnual,
          // Positiva/negativa só é definitiva com os 6 períodos lançados (igual a situacaoAprovacao).
          positiva: mediaAnual == null || !periodosCompletos(p) ? null : parseFloat(mediaAnual) >= minimo,
        };
      });
      return {
        matricula_id: a.matricula_id, aluno_id: a.aluno_id, aluno_nome: a.aluno_nome,
        disciplinas: discAluno, media_geral: media(discAluno.map((d) => d.media)),
        negativas: discAluno.filter((d) => d.positiva === false).length,
      };
    });

    return res.json({
      turma: cabecalho, limites, nota_minima: minimo, periodos, disciplinas,
      disciplina_selecionada: disciplinaSelecionada,
      alunos: lista, gerado_em: new Date().toISOString(),
    });
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ message: 'Tabelas académicas em falta. Execute: node backend/scripts/migrate-academico.js' });
    }
    console.error('[relatorioNotasTurma]', err.message);
    return res.status(500).json({ message: 'Erro interno do servidor.' });
  }
};

module.exports = { relatorioNotasTurma };
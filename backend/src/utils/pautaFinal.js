/**
 * Pauta final de uma turma: situação de cada aluno em cada disciplina e o
 * resultado do ano (aprovado, recurso, reprovado, incompleto, e o resultado
 * depois do recurso). Função pura: recebe as linhas já lidas da base de dados.
 *
 * É usada pelo ecrã da pauta (academicoController) e pelo BI (resultados
 * finais), para que os dois dêem sempre o mesmo resultado.
 */
const {
  PERIODOS_VALIDOS,
  normalizarPeriodoKey,
  situacaoAprovacao,
  situacaoComConfig,
  situacaoFinalAluno,
} = require('./academicoRules');

const chave = (matriculaId, disciplinaId) => `${matriculaId}-${disciplinaId}`;

/**
 * @param {object} p
 * @param {number} p.serieClasse
 * @param {{exame_nacional, defesa_final}} p.config
 * @param {Array<{id, nome, disciplina_chave}>} p.disciplinas
 * @param {Array<{matricula_id, aluno_nome}>} p.alunos
 * @param {Array<{matricula_id, disciplina_id, periodo, nota}>} p.notasTrim  1PP..3PT
 * @param {Array<{matricula_id, disciplina_id, nota}>} p.notasRec            REC
 * @param {Array<{matricula_id, disciplina_id, periodo, nota}>} p.notasFinais EXN/DEF/CH2
 */
function calcularPautaFinal({ serieClasse, config, disciplinas, alunos, notasTrim = [], notasRec = [], notasFinais = [] }) {
  const periodosPorAlunoDisc = new Map();
  for (const r of notasTrim) {
    const k = chave(r.matricula_id, r.disciplina_id);
    if (!periodosPorAlunoDisc.has(k)) periodosPorAlunoDisc.set(k, {});
    periodosPorAlunoDisc.get(k)[normalizarPeriodoKey(r.periodo)] = r.nota;
  }
  const recursoPorAlunoDisc = new Map();
  for (const r of notasRec) recursoPorAlunoDisc.set(chave(r.matricula_id, r.disciplina_id), r.nota);
  const finaisPorAlunoDisc = new Map();
  for (const r of notasFinais) {
    const k = chave(r.matricula_id, r.disciplina_id);
    if (!finaisPorAlunoDisc.has(k)) finaisPorAlunoDisc.set(k, {});
    finaisPorAlunoDisc.get(k)[r.periodo] = r.nota;
  }

  return alunos.map((a) => {
    const disciplinasAluno = disciplinas.map((d) => {
      const k = chave(a.matricula_id, d.id);
      const periodos = periodosPorAlunoDisc.get(k) || {};
      const finais = finaisPorAlunoDisc.get(k) || {};
      let situacao;
      let avaliacaoStatus = null;
      if (config && (config.exame_nacional || config.defesa_final)) {
        const notaFinal = config.exame_nacional ? (finais.EXN ?? null) : (finais.DEF ?? null);
        const avaliacao = situacaoComConfig(periodos, serieClasse, config, notaFinal, finais.CH2 ?? null);
        avaliacaoStatus = avaliacao.status;
        situacao = ['aprovado', 'aprovado_2a_chamada'].includes(avaliacao.status)
          ? 'aprovado'
          : avaliacao.status === 'reprovado' ? 'reprovado' : null;
      } else {
        situacao = situacaoAprovacao(periodos, serieClasse);
      }
      const periodosEmFalta = PERIODOS_VALIDOS.filter((periodo) =>
        periodos[periodo] === undefined || periodos[periodo] === null || periodos[periodo] === ''
      );
      return {
        disciplina_id: d.id,
        nome: d.nome,
        disciplina_chave: !!d.disciplina_chave,
        situacao,
        avaliacao_status: avaliacaoStatus,
        recurso_nota: recursoPorAlunoDisc.get(k) ?? null,
        periodos_em_falta: periodosEmFalta,
      };
    });

    const final = situacaoFinalAluno(disciplinasAluno, serieClasse);

    let resultadoFinal = final.resultado;
    if (final.resultado === 'recurso') {
      const negativasComRecurso = final.negativas.map((n) => ({
        ...n,
        recurso_nota: disciplinasAluno.find((d) => d.disciplina_id === n.disciplina_id)?.recurso_nota ?? null,
      }));
      const faltaRecurso = negativasComRecurso.some((n) => n.recurso_nota == null);
      if (!faltaRecurso) {
        const algumaReprovada = negativasComRecurso.some((n) => parseFloat(n.recurso_nota) < 10);
        resultadoFinal = algumaReprovada ? 'reprovado_apos_recurso' : 'aprovado_apos_recurso';
      }
    }

    return {
      matricula_id: a.matricula_id,
      aluno_nome: a.aluno_nome,
      disciplinas: disciplinasAluno,
      resultado: resultadoFinal,
      negativas: final.negativas.map((n) => ({ disciplina_id: n.disciplina_id, nome: n.nome })),
      disciplinas_incompletas: disciplinasAluno
        .filter((d) => d.situacao == null)
        .map((d) => ({
          disciplina_id: d.disciplina_id,
          nome: d.nome,
          periodos_em_falta: d.periodos_em_falta,
          avaliacao_status: d.avaliacao_status,
        })),
      motivo: final.motivo,
    };
  });
}

/** Agrupa os resultados em categorias para o BI. */
function categoriaResultado(resultado) {
  if (resultado === 'aprovado' || resultado === 'aprovado_apos_recurso') return 'transita';
  if (resultado === 'reprovado' || resultado === 'reprovado_apos_recurso') return 'nao_transita';
  if (resultado === 'recurso') return 'recurso';
  return 'incompleto';
}

module.exports = { calcularPautaFinal, categoriaResultado };

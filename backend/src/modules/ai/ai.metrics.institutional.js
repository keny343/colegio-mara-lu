/**
 * Indicadores de desempenho institucional (lançamento de notas, inscrições e
 * matrículas, assiduidade) e o painel da direcção.
 *
 * Mesmas regras do resto do catálogo: SQL fixo, só leitura, cálculos aqui no
 * backend; a IA apenas interpreta o resultado.
 */
const PERIODOS = ['1PP', '1PT', '2PP', '2PT', '3PP', '3PT'];
const MUITAS_FALTAS = 5;

const pct = (parte, total) => (total > 0 ? Math.round((parte / total) * 1000) / 10 : null);
const minimoDaClasse = (classe) => (Number(classe) <= 6 ? 5 : 10);

/**
 * Lançamento de notas por turma, disciplina e professor.
 * O período de referência de cada turma é o mais avançado em que já há notas
 * nessa turma (em qualquer disciplina): até aí, todas as provas deviam estar
 * lançadas. O que vem depois é período ainda em curso, não falta.
 */
function calcularLancamentos(rows) {
  const turmas = new Map();
  for (const r of rows) {
    if (!turmas.has(r.turma_id)) {
      turmas.set(r.turma_id, { turma: r.turma, classe: r.classe, alunos: Number(r.alunos) || 0, progresso: -1, pares: new Map() });
    }
    const t = turmas.get(r.turma_id);
    const key = `${r.disciplina_id}|${r.professor_id}`;
    if (!t.pares.has(key)) {
      t.pares.set(key, { disciplina: r.disciplina, professor: r.professor, professor_id: r.professor_id, porPeriodo: {} });
    }
    if (r.periodo) {
      const idx = PERIODOS.indexOf(r.periodo);
      if (idx >= 0) {
        t.pares.get(key).porPeriodo[r.periodo] = Number(r.lancadas) || 0;
        if (Number(r.lancadas) > 0) t.progresso = Math.max(t.progresso, idx);
      }
    }
  }

  const linhas = [];
  for (const t of turmas.values()) {
    const periodosEsperados = PERIODOS.slice(0, t.progresso + 1);
    for (const par of t.pares.values()) {
      const esperadas = t.alunos * periodosEsperados.length;
      const lancadas = periodosEsperados.reduce((s, p) => s + Math.min(par.porPeriodo[p] || 0, t.alunos), 0);
      const emFalta = Math.max(0, esperadas - lancadas);
      const periodosEmFalta = periodosEsperados.filter((p) => (par.porPeriodo[p] || 0) < t.alunos);
      linhas.push({
        professor: par.professor,
        professor_id: par.professor_id,
        turma: t.turma,
        disciplina: par.disciplina,
        lancadas,
        esperadas,
        percentagem: pct(lancadas, esperadas),
        em_falta: emFalta,
        periodos_em_falta: periodosEmFalta.join(', ') || '—',
        situacao: t.progresso < 0 ? 'Sem lançamentos na turma' : emFalta === 0 ? 'Em dia' : 'Com notas em falta',
      });
    }
  }
  linhas.sort((a, b) => b.em_falta - a.em_falta || String(a.professor).localeCompare(String(b.professor)));
  return linhas;
}

function resumoLancamentos(linhas) {
  const esperadas = linhas.reduce((s, l) => s + l.esperadas, 0);
  const lancadas = linhas.reduce((s, l) => s + l.lancadas, 0);
  const comFalta = linhas.filter((l) => l.em_falta > 0);
  const professoresComFalta = new Set(comFalta.map((l) => l.professor));
  const porProfessor = new Map();
  for (const l of linhas) {
    const p = porProfessor.get(l.professor) || { esperadas: 0, lancadas: 0 };
    p.esperadas += l.esperadas;
    p.lancadas += l.lancadas;
    porProfessor.set(l.professor, p);
  }
  return {
    esperadas,
    lancadas,
    emFalta: Math.max(0, esperadas - lancadas),
    percentagem: pct(lancadas, esperadas),
    professoresComFalta: professoresComFalta.size,
    porProfessor: [...porProfessor.entries()]
      .map(([professor, v]) => ({ etiqueta: String(professor), valor: pct(v.lancadas, v.esperadas) ?? 0 }))
      .sort((a, b) => a.valor - b.valor),
  };
}

const SQL_LANCAMENTOS = `SELECT t.id AS turma_id, t.nome AS turma, t.serie_classe AS classe,
         d.id AS disciplina_id, d.nome AS disciplina,
         u.id AS professor_id, u.nome AS professor,
         (SELECT COUNT(*) FROM matriculas mx WHERE mx.turma_id = t.id AND mx.status = 'ativa') AS alunos,
         n.periodo, COUNT(DISTINCT n.matricula_id) AS lancadas
  FROM turma_professores tp
  INNER JOIN turmas t ON t.id = tp.turma_id AND t.ativo = 1
  INNER JOIN disciplinas d ON d.id = tp.disciplina_id
  INNER JOIN usuarios u ON u.id = tp.professor_id
  LEFT JOIN matriculas m ON m.turma_id = t.id AND m.status = 'ativa'
  LEFT JOIN notas n ON n.matricula_id = m.id AND n.disciplina_id = d.id
  GROUP BY t.id, t.nome, t.serie_classe, d.id, d.nome, u.id, u.nome, n.periodo`;

const SQL_ASSIDUIDADE = `SELECT t.id AS turma_id, t.nome AS turma, t.serie_classe AS classe,
         COUNT(DISTINCT m.id) AS alunos,
         COUNT(f.id) AS faltas,
         SUM(CASE WHEN f.justificativa IS NOT NULL AND f.justificativa <> '' THEN 1 ELSE 0 END) AS justificadas
  FROM turmas t
  INNER JOIN matriculas m ON m.turma_id = t.id AND m.status = 'ativa'
  LEFT JOIN faltas f ON f.matricula_id = m.id
  WHERE t.ativo = 1
  GROUP BY t.id, t.nome, t.serie_classe
  ORDER BY t.serie_classe, t.nome`;

const SQL_FALTAS_POR_ALUNO = `SELECT m.turma_id, m.id AS matricula_id, COUNT(f.id) AS faltas
  FROM matriculas m
  INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
  LEFT JOIN faltas f ON f.matricula_id = m.id
  WHERE m.status = 'ativa'
  GROUP BY m.turma_id, m.id`;

function calcularAssiduidade(turmasRows, alunosRows) {
  const muitas = new Map();
  for (const r of alunosRows) {
    if (Number(r.faltas) >= MUITAS_FALTAS) muitas.set(r.turma_id, (muitas.get(r.turma_id) || 0) + 1);
  }
  return turmasRows.map((r) => {
    const alunos = Number(r.alunos) || 0;
    const faltas = Number(r.faltas) || 0;
    return {
      turma: r.turma,
      alunos,
      faltas,
      faltas_por_aluno: alunos ? Math.round((faltas / alunos) * 10) / 10 : 0,
      justificadas_pct: pct(Number(r.justificadas) || 0, faltas) ?? 0,
      alunos_muitas_faltas: muitas.get(r.turma_id) || 0,
    };
  });
}

function build({ analyticsDb, timeout, loadStudentAcademicMatrix }) {
  const query = (sql) => analyticsDb.query({ sql, timeout }).then(([rows]) => rows);

  return {
    lancamento_notas: {
      id: 'lancamento_notas',
      name: 'Lançamento de notas por professor e turma',
      description: 'Percentagem das provas já lançadas em cada turma e disciplina, até ao período mais avançado dessa turma. O período ainda em curso não conta como falta.',
      formula: 'notas lançadas / (alunos activos × períodos até ao último período com notas na turma)',
      source: 'turma_professores, turmas, matriculas, notas',
      period: 'situação actual do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run() {
        const linhas = calcularLancamentos(await query(SQL_LANCAMENTOS));
        if (!linhas.length) return { insufficientData: true, cards: [], rows: [] };
        const r = resumoLancamentos(linhas);
        return {
          cards: [
            { label: 'Notas lançadas (%)', value: r.percentagem ?? 0 },
            { label: 'Notas em falta', value: r.emFalta },
            { label: 'Professores com notas em falta', value: r.professoresComFalta },
            { label: 'Disciplinas/turmas acompanhadas', value: linhas.length },
          ],
          chart: { type: 'bar', title: 'Notas lançadas por professor (%)', dataKey: 'valor', nameKey: 'etiqueta', data: r.porProfessor },
          table: {
            columns: [
              { key: 'professor', label: 'Professor' },
              { key: 'turma', label: 'Turma' },
              { key: 'disciplina', label: 'Disciplina' },
              { key: 'percentagem', label: 'Lançadas (%)' },
              { key: 'em_falta', label: 'Em falta' },
              { key: 'periodos_em_falta', label: 'Períodos em falta' },
              { key: 'situacao', label: 'Situação' },
            ],
            rows: linhas.slice(0, 60),
          },
          rows: linhas,
        };
      },
    },

    evolucao_inscricoes: {
      id: 'evolucao_inscricoes',
      name: 'Evolução de inscrições e matrículas',
      description: 'Inscrições recebidas e matrículas registadas por mês, com o estado das inscrições.',
      formula: 'contagens por mês (data da inscrição e data da matrícula)',
      source: 'inscricoes, matriculas',
      period: 'todos os meses com registos',
      chart: 'line',
      keywords: [],
      async run() {
        const [insc, mats, estados] = await Promise.all([
          query(`SELECT DATE_FORMAT(data_inscricao, '%Y-%m') AS mes, COUNT(*) AS total,
                        SUM(status = 'aprovada') AS aprovadas, SUM(status IN ('pendente', 'em_analise')) AS por_decidir
                 FROM inscricoes GROUP BY mes ORDER BY mes`),
          query(`SELECT DATE_FORMAT(data_matricula, '%Y-%m') AS mes, COUNT(*) AS total FROM matriculas GROUP BY mes ORDER BY mes`),
          query(`SELECT status, COUNT(*) AS total FROM inscricoes GROUP BY status`),
        ]);
        const meses = [...new Set([...insc.map((r) => r.mes), ...mats.map((r) => r.mes)])].filter(Boolean).sort();
        if (!meses.length) return { insufficientData: true, cards: [], rows: [] };
        const porEstado = Object.fromEntries(estados.map((e) => [e.status, Number(e.total) || 0]));
        const decididas = (porEstado.aprovada || 0) + (porEstado.rejeitada || 0);
        const linhas = meses.map((mes) => {
          const i = insc.find((r) => r.mes === mes) || {};
          const m = mats.find((r) => r.mes === mes) || {};
          return {
            mes,
            inscricoes: Number(i.total) || 0,
            aprovadas: Number(i.aprovadas) || 0,
            por_decidir: Number(i.por_decidir) || 0,
            matriculas: Number(m.total) || 0,
          };
        });
        return {
          cards: [
            { label: 'Inscrições recebidas', value: linhas.reduce((s, l) => s + l.inscricoes, 0) },
            { label: 'Inscrições por decidir', value: (porEstado.pendente || 0) + (porEstado.em_analise || 0) },
            { label: 'Taxa de aprovação das inscrições decididas (%)', value: pct(porEstado.aprovada || 0, decididas) ?? 0 },
            { label: 'Matrículas registadas', value: linhas.reduce((s, l) => s + l.matriculas, 0) },
          ],
          chart: { type: 'line', title: 'Inscrições por mês', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: l.mes, valor: l.inscricoes })) },
          table: {
            columns: [
              { key: 'mes', label: 'Mês' },
              { key: 'inscricoes', label: 'Inscrições' },
              { key: 'aprovadas', label: 'Aprovadas' },
              { key: 'por_decidir', label: 'Por decidir' },
              { key: 'matriculas', label: 'Matrículas' },
            ],
            rows: linhas,
          },
          rows: linhas,
        };
      },
    },

    assiduidade_por_turma: {
      id: 'assiduidade_por_turma',
      name: 'Assiduidade por turma',
      description: `Faltas por aluno em cada turma, percentagem de faltas justificadas e alunos com ${MUITAS_FALTAS} ou mais faltas.`,
      formula: 'faltas da turma / alunos com matrícula activa',
      source: 'faltas, matriculas, turmas',
      period: 'todos os registos do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run() {
        const [turmasRows, alunosRows] = await Promise.all([query(SQL_ASSIDUIDADE), query(SQL_FALTAS_POR_ALUNO)]);
        const linhas = calcularAssiduidade(turmasRows, alunosRows);
        if (!linhas.length) return { insufficientData: true, cards: [], rows: [] };
        const alunos = linhas.reduce((s, l) => s + l.alunos, 0);
        const faltas = linhas.reduce((s, l) => s + l.faltas, 0);
        const justificadas = turmasRows.reduce((s, r) => s + (Number(r.justificadas) || 0), 0);
        return {
          cards: [
            { label: 'Faltas por aluno (média)', value: alunos ? Math.round((faltas / alunos) * 10) / 10 : 0 },
            { label: 'Faltas justificadas (%)', value: pct(justificadas, faltas) ?? 0 },
            { label: `Alunos com ${MUITAS_FALTAS} ou mais faltas`, value: linhas.reduce((s, l) => s + l.alunos_muitas_faltas, 0) },
            { label: 'Total de faltas', value: faltas },
          ],
          chart: { type: 'bar', title: 'Faltas por aluno, por turma', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: l.turma, valor: l.faltas_por_aluno })) },
          table: {
            columns: [
              { key: 'turma', label: 'Turma' },
              { key: 'alunos', label: 'Alunos' },
              { key: 'faltas', label: 'Faltas' },
              { key: 'faltas_por_aluno', label: 'Faltas por aluno' },
              { key: 'justificadas_pct', label: 'Justificadas (%)' },
              { key: 'alunos_muitas_faltas', label: `Alunos com ${MUITAS_FALTAS}+ faltas` },
            ],
            rows: linhas,
          },
          rows: linhas,
        };
      },
    },

    painel_direccao: {
      id: 'painel_direccao',
      name: 'Painel da direcção',
      description: 'Os principais indicadores académicos e institucionais numa só vista: alunos com negativas, lançamento de notas, assiduidade e inscrições por decidir.',
      formula: 'negativas = média actual da disciplina abaixo do mínimo da classe (5 ou 10); restantes como nos indicadores de lançamento, assiduidade e inscrições',
      source: 'matriculas, turmas, notas, turma_professores, faltas, inscricoes, usuarios',
      period: 'situação actual do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run() {
        const [matrix, lanc, turmasF, alunosF, porDecidir, professores] = await Promise.all([
          loadStudentAcademicMatrix(),
          query(SQL_LANCAMENTOS),
          query(SQL_ASSIDUIDADE),
          query(SQL_FALTAS_POR_ALUNO),
          query(`SELECT COUNT(*) AS total FROM inscricoes WHERE status IN ('pendente', 'em_analise')`),
          query(`SELECT COUNT(*) AS total FROM usuarios WHERE role = 'professor' AND ativo = 1`),
        ]);

        // Alunos com pelo menos uma disciplina com média actual negativa.
        const porTurma = new Map();
        for (const st of matrix) {
          const t = porTurma.get(st.turma) || { turma: st.turma, alunos: 0, com_negativas: 0 };
          t.alunos += 1;
          const minimo = minimoDaClasse(st.classe);
          const negativa = (st.disciplinas || []).some((d) => {
            const medias = [1, 2, 3]
              .map((tri) => [d.notas[tri].parcial, d.notas[tri].trimestral].filter((v) => v !== null && v !== undefined))
              .filter((v) => v.length)
              .map((v) => v.reduce((a, b) => a + b, 0) / v.length);
            if (!medias.length) return false;
            return medias.reduce((a, b) => a + b, 0) / medias.length < minimo;
          });
          if (negativa) t.com_negativas += 1;
          porTurma.set(st.turma, t);
        }

        const lancLinhas = calcularLancamentos(lanc);
        const lancPorTurma = new Map();
        for (const l of lancLinhas) {
          const v = lancPorTurma.get(l.turma) || { e: 0, l: 0 };
          v.e += l.esperadas;
          v.l += l.lancadas;
          lancPorTurma.set(l.turma, v);
        }
        const assid = new Map(calcularAssiduidade(turmasF, alunosF).map((a) => [a.turma, a]));
        const rLanc = resumoLancamentos(lancLinhas);

        const linhas = [...porTurma.values()].map((t) => ({
          turma: t.turma,
          alunos: t.alunos,
          com_negativas: t.com_negativas,
          negativas_pct: pct(t.com_negativas, t.alunos) ?? 0,
          notas_lancadas_pct: lancPorTurma.has(t.turma) ? pct(lancPorTurma.get(t.turma).l, lancPorTurma.get(t.turma).e) ?? 0 : null,
          faltas_por_aluno: assid.get(t.turma)?.faltas_por_aluno ?? 0,
        })).sort((a, b) => b.negativas_pct - a.negativas_pct);
        if (!linhas.length) return { insufficientData: true, cards: [], rows: [] };

        const alunosTotal = linhas.reduce((s, l) => s + l.alunos, 0);
        const comNegativas = linhas.reduce((s, l) => s + l.com_negativas, 0);
        const faltasTotal = [...assid.values()].reduce((s, a) => s + a.faltas, 0);
        return {
          cards: [
            { label: 'Alunos com matrícula activa', value: alunosTotal },
            { label: 'Alunos com negativas (%)', value: pct(comNegativas, alunosTotal) ?? 0 },
            { label: 'Notas lançadas (%)', value: rLanc.percentagem ?? 0 },
            { label: 'Professores com notas em falta', value: rLanc.professoresComFalta },
            { label: 'Faltas por aluno (média)', value: alunosTotal ? Math.round((faltasTotal / alunosTotal) * 10) / 10 : 0 },
            { label: 'Inscrições por decidir', value: Number(porDecidir[0]?.total) || 0 },
            { label: 'Turmas activas', value: linhas.length },
            { label: 'Professores activos', value: Number(professores[0]?.total) || 0 },
          ],
          chart: { type: 'bar', title: 'Alunos com negativas por turma (%)', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: l.turma, valor: l.negativas_pct })) },
          table: {
            columns: [
              { key: 'turma', label: 'Turma' },
              { key: 'alunos', label: 'Alunos' },
              { key: 'com_negativas', label: 'Com negativas' },
              { key: 'negativas_pct', label: 'Com negativas (%)' },
              { key: 'notas_lancadas_pct', label: 'Notas lançadas (%)' },
              { key: 'faltas_por_aluno', label: 'Faltas por aluno' },
            ],
            rows: linhas,
          },
          rows: linhas,
        };
      },
    },
  };
}

// Perguntas que apontam para estes indicadores (verificadas antes do catálogo
// geral, porque "faltas" e "notas" já apanham outros indicadores).
function matchInstitucional(normalized) {
  if (/\bpainel\b|\bindicadores principais\b|\bvisao da direc?cao\b|\bpara a direc?cao\b/.test(normalized)) return 'painel_direccao';
  // "Resumo/situação dos professores": o indicador dos professores é o dos lançamentos.
  if (/\b(resumo|situacao|ponto de situacao|visao geral)\b.*\bprofessor(es)?\b/.test(normalized)) return 'lancamento_notas';
  // "por dançar"/"para lançar": erros frequentes do ditado por voz.
  if (/\b(notas?|provas?) (por|para|a) (lancar|dancar|lacar|alancar)\b/.test(normalized)) return 'lancamento_notas';
  if (/\b(lancamento|lancad[oa]s?|lancar|em falta|por lancar|pendentes?|atrasad[oa]s?)\b/.test(normalized) &&
      /\b(notas?|provas?|avaliacoes|professor(es)?)\b/.test(normalized)) return 'lancamento_notas';
  if (/\b(assiduidade|faltas?)\b/.test(normalized) && /\b(turmas?|por aluno|justificad)/.test(normalized)) return 'assiduidade_por_turma';
  if (/\b(inscricoes|inscritos|matriculas|candidaturas)\b/.test(normalized) &&
      /\b(evolucao|por mes|mensal|ao longo|tendencia|crescimento)\b/.test(normalized)) return 'evolucao_inscricoes';
  return null;
}

module.exports = { build, matchInstitucional, SQL_LANCAMENTOS, calcularLancamentos, resumoLancamentos, calcularAssiduidade, PERIODOS };

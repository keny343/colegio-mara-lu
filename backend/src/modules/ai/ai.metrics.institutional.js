/**
 * Indicadores de desempenho institucional (lançamento de notas, inscrições e
 * matrículas, assiduidade) e o painel da direcção.
 *
 * Mesmas regras do resto do catálogo: SQL fixo, só leitura, cálculos aqui no
 * backend; a IA apenas interpreta o resultado.
 */
const decision = require('./ai.decision');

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
      turmas.set(r.turma_id, { turma_id: Number(r.turma_id), turma: r.turma, classe: r.classe, alunos: Number(r.alunos) || 0, progresso: -1, pares: new Map() });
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
        turma_id: t.turma_id,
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
      turma_id: Number(r.turma_id),
      turma: r.turma,
      alunos,
      faltas,
      faltas_por_aluno: alunos ? Math.round((faltas / alunos) * 10) / 10 : 0,
      justificadas_pct: pct(Number(r.justificadas) || 0, faltas) ?? 0,
      alunos_muitas_faltas: muitas.get(r.turma_id) || 0,
    };
  });
}

const SQL_ANOS = `SELECT t.ano_letivo,
         COUNT(DISTINCT m.aluno_id) AS alunos,
         COUNT(n.id) AS notas,
         SUM(CASE WHEN n.nota >= (CASE WHEN t.serie_classe <= 6 THEN 5 ELSE 10 END) THEN 1 ELSE 0 END) AS positivas,
         AVG(n.nota * 100 / (CASE WHEN t.serie_classe <= 6 THEN 10 ELSE 20 END)) AS media_pct
  FROM notas n
  INNER JOIN matriculas m ON m.id = n.matricula_id
  INNER JOIN turmas t ON t.id = m.turma_id
  WHERE n.nota IS NOT NULL AND t.ano_letivo IS NOT NULL
  GROUP BY t.ano_letivo
  ORDER BY t.ano_letivo`;

/** "9.ª classe", "da 10 classe" → número da classe (ou null). */
function extractClasse(question = '') {
  const n = String(question || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const m = n.match(/\b(1[0-3]|[0-9])\s*\.?\s*[ao]?\s*classe\b/);
  return m ? Number(m[1]) : null;
}

function opcoesFiltro(matrix, cursos) {
  const classes = [...new Set(matrix.map((st) => Number(st.classe)))].sort((a, b) => a - b);
  const comAlunos = new Set(matrix.map((st) => Number(st.curso_id)).filter(Boolean));
  return { classes, cursos: cursos.filter((c) => comAlunos.has(Number(c.id))).map((c) => ({ id: Number(c.id), nome: c.nome })) };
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
      name: 'Faltas por turma',
      description: `Faltas registadas por aluno em cada turma (não é uma taxa de assiduidade: o sistema não regista as aulas dadas nem as presenças), percentagem de faltas justificadas e alunos com ${MUITAS_FALTAS} ou mais faltas.`,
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
      async run(question, options = {}) {
        const filtros = options.filtros || {};
        const metas = options.metas || decision.METAS_PADRAO;
        const [matrixAll, lanc, turmasF, alunosF, porDecidir, professores, faltasRows, aulasRows, cursos] = await Promise.all([
          loadStudentAcademicMatrix(),
          query(SQL_LANCAMENTOS),
          query(SQL_ASSIDUIDADE),
          query(SQL_FALTAS_POR_ALUNO),
          query(`SELECT COUNT(*) AS total FROM inscricoes WHERE status IN ('pendente', 'em_analise')`),
          query(`SELECT COUNT(*) AS total FROM usuarios WHERE role = 'professor' AND ativo = 1`),
          query(decision.SQL_FALTAS_INJUSTIFICADAS),
          query(decision.SQL_AULAS_POR_SEMANA),
          query('SELECT id, nome FROM cursos WHERE ativo = 1 ORDER BY nome'),
        ]);
        const matrix = decision.filtrarAlunos(matrixAll, filtros);
        const turmaIds = new Set(matrix.map((st) => Number(st.turma_id)));
        const filtrado = Boolean(filtros.trimestre || filtros.classe != null || filtros.curso_id);

        // Alunos com pelo menos uma disciplina com média negativa (no
        // trimestre escolhido, ou na média actual dos trimestres com notas).
        const riscos = decision.calcularRiscos(matrix, faltasRows, aulasRows);
        const riscoPorMatricula = new Map(riscos.map((r) => [r.matricula_id, r]));
        const porTurma = new Map();
        for (const st of matrix) {
          const t = porTurma.get(st.turma) || { turma: st.turma, turma_id: st.turma_id, alunos: 0, com_negativas: 0, risco_alto: 0 };
          t.alunos += 1;
          const minimo = minimoDaClasse(st.classe);
          const negativa = filtros.trimestre
            ? (decision.alunoNoTrimestre(st, filtros.trimestre) || { negativas: 0 }).negativas > 0
            : (st.disciplinas || []).some((d) => {
              const m = decision.mediaActual(d);
              return m !== null && m < minimo;
            });
          if (negativa) t.com_negativas += 1;
          if ((riscoPorMatricula.get(st.matricula_id) || {}).nivel === 'alto') t.risco_alto += 1;
          porTurma.set(st.turma, t);
        }

        const lancLinhas = calcularLancamentos(lanc).filter((l) => turmaIds.has(Number(l.turma_id)));
        const lancPorTurma = new Map();
        for (const l of lancLinhas) {
          const v = lancPorTurma.get(l.turma) || { e: 0, l: 0 };
          v.e += l.esperadas;
          v.l += l.lancadas;
          lancPorTurma.set(l.turma, v);
        }
        const assid = new Map(calcularAssiduidade(turmasF, alunosF)
          .filter((a) => turmaIds.has(Number(a.turma_id)))
          .map((a) => [a.turma, a]));
        const rLanc = resumoLancamentos(lancLinhas);
        const evolucao = decision.calcularEvolucao(matrix);

        const linhas = [...porTurma.values()].map((t) => {
          const evo = evolucao.linhas.find((e) => e.turma === t.turma);
          return {
            turma: t.turma,
            turma_id: t.turma_id,
            alunos: t.alunos,
            com_negativas: t.com_negativas,
            negativas_pct: pct(t.com_negativas, t.alunos) ?? 0,
            risco_alto: t.risco_alto,
            notas_lancadas_pct: lancPorTurma.has(t.turma) ? pct(lancPorTurma.get(t.turma).l, lancPorTurma.get(t.turma).e) ?? 0 : null,
            faltas_por_aluno: assid.get(t.turma)?.faltas_por_aluno ?? 0,
            tendencia: evo ? evo.tendencia : 'sem comparação',
          };
        }).sort((a, b) => b.negativas_pct - a.negativas_pct);
        if (!linhas.length) {
          return {
            insufficientData: true, cards: [], rows: [],
            extra: { filtros: { descricao: decision.descreverFiltros(filtros, cursos), opcoes: opcoesFiltro(matrixAll, cursos) } },
          };
        }

        const alunosTotal = linhas.reduce((s, l) => s + l.alunos, 0);
        const comNegativas = linhas.reduce((s, l) => s + l.com_negativas, 0);
        const faltasTotal = [...assid.values()].reduce((s, a) => s + a.faltas, 0);
        const riscoAlto = riscos.filter((r) => r.nivel === 'alto').length;
        const comMeta = (card, chave) => {
          const meta = metas[chave];
          return { ...card, key: chave, estado: decision.semaforo(card.value, meta), meta: meta ? decision.descreverMeta(meta) : null };
        };
        const negativasPct = pct(comNegativas, alunosTotal) ?? 0;
        const cardNegativas = comMeta({ label: 'Alunos com negativas na média actual (%)', value: negativasPct }, 'negativas_pct');
        if (!filtros.trimestre && evolucao.variacaoGlobal) {
          cardNegativas.variacao = evolucao.variacaoGlobal.valor;
          cardNegativas.variacaoTexto = `${evolucao.variacaoGlobal.valor > 0 ? '+' : ''}${String(evolucao.variacaoGlobal.valor).replace('.', ',')} pp do ${evolucao.variacaoGlobal.de}.º para o ${evolucao.variacaoGlobal.para}.º trimestre (${evolucao.variacaoGlobal.alunos} alunos com os dois trimestres fechados)`;
          cardNegativas.melhorSeDescer = true;
        }
        // Taxa oficial: só resultados trimestrais completos (parcial e trimestral).
        let completos = 0;
        let aprovados = 0;
        for (const st of matrix) {
          const minimo = minimoDaClasse(st.classe);
          for (const d of st.disciplinas || []) {
            for (const t of filtros.trimestre ? [filtros.trimestre] : [1, 2, 3]) {
              const m = decision.mediaTrimestralCompleta(d, t);
              if (m === null) continue;
              completos += 1;
              if (Math.round(m * 10) / 10 >= minimo) aprovados += 1;
            }
          }
        }
        const descricao = decision.descreverFiltros(filtros, cursos);
        return {
          period: descricao ? `${descricao} · situação actual do ano lectivo` : undefined,
          cards: [
            { label: 'Alunos com matrícula activa', value: alunosTotal },
            cardNegativas,
            { label: 'Aprovação nos trimestres fechados (%)', value: pct(aprovados, completos) ?? 0 },
            comMeta({ label: 'Alunos em risco alto (%)', value: pct(riscoAlto, alunosTotal) ?? 0 }, 'risco_alto_pct'),
            comMeta({ label: 'Notas lançadas (%)', value: rLanc.percentagem ?? 0 }, 'notas_lancadas_pct'),
            { label: 'Professores com notas em falta', value: rLanc.professoresComFalta },
            comMeta({ label: 'Faltas por aluno (média)', value: alunosTotal ? Math.round((faltasTotal / alunosTotal) * 10) / 10 : 0 }, 'faltas_por_aluno'),
            { label: filtrado ? 'Inscrições por decidir (todas)' : 'Inscrições por decidir', value: Number(porDecidir[0]?.total) || 0 },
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
              { key: 'risco_alto', label: 'Risco alto' },
              { key: 'tendencia', label: 'Tendência' },
              { key: 'notas_lancadas_pct', label: 'Notas lançadas (%)' },
              { key: 'faltas_por_aluno', label: 'Faltas por aluno' },
            ],
            rows: linhas,
          },
          rows: linhas,
          extra: {
            filtros: { descricao, opcoes: opcoesFiltro(matrixAll, cursos) },
            evolucao: evolucao.global,
            riscoAlto: riscos.filter((r) => r.nivel === 'alto').slice(0, 10),
          },
        };
      },
    },

    evolucao_trimestral: {
      id: 'evolucao_trimestral',
      name: 'Evolução por trimestre',
      description: 'Compara os trimestres lado a lado: percentagem de alunos com pelo menos uma negativa e média (em % da escala) em cada trimestre, por turma, com a tendência entre os dois últimos trimestres com notas.',
      formula: 'por trimestre: média de cada disciplina = média das provas lançadas; aluno com negativa se alguma média < mínimo (5 ou 10); tendência = variação em pontos percentuais',
      source: 'matriculas, turmas, notas',
      period: '1.º, 2.º e 3.º trimestres do ano lectivo',
      chart: 'line',
      keywords: [],
      async run(question) {
        const classe = extractClasse(question);
        const matrix = (await loadStudentAcademicMatrix()).filter((st) => classe === null || Number(st.classe) === classe);
        const ev = decision.calcularEvolucao(matrix);
        const comDados = ev.global.filter((t) => t.alunos > 0);
        if (comDados.length === 0) return { insufficientData: true, cards: [], rows: [] };
        const fmtV = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v}`);
        return {
          period: classe !== null ? `${classe}.ª classe · 1.º, 2.º e 3.º trimestres` : undefined,
          cards: [
            ...ev.global.filter((t) => t.alunos > 0).map((t) => ({ label: `Com negativas no ${t.trimestre}.º trimestre (%)`, value: t.com_negativas_pct })),
            { label: 'Variação (pontos percentuais)', value: ev.variacaoGlobal ? ev.variacaoGlobal.valor : 0 },
            { label: 'Turmas a melhorar', value: ev.linhas.filter((l) => l.tendencia === 'a melhorar').length },
            { label: 'Turmas a piorar', value: ev.linhas.filter((l) => l.tendencia === 'a piorar').length },
          ],
          chart: { type: 'line', title: 'Alunos com negativas por trimestre (%)', dataKey: 'valor', nameKey: 'etiqueta', data: comDados.map((t) => ({ etiqueta: `${t.trimestre}.º trimestre`, valor: t.com_negativas_pct })) },
          table: {
            columns: [
              { key: 'turma', label: 'Turma' },
              { key: 't1', label: '1.º trim. (%)' },
              { key: 't2', label: '2.º trim. (%)' },
              { key: 't3', label: '3.º trim. (%)' },
              { key: 'variacao_txt', label: 'Variação (pp)' },
              { key: 'tendencia', label: 'Tendência' },
            ],
            rows: ev.linhas.map((l) => ({ ...l, variacao_txt: fmtV(l.variacao) })),
          },
          rows: ev.linhas,
          insightData: { global: ev.global, variacaoGlobal: ev.variacaoGlobal },
        };
      },
    },

    comparacao_anos: {
      id: 'comparacao_anos',
      name: 'Comparação entre anos lectivos',
      description: 'Percentagem de notas positivas e média (em % da escala) em cada ano lectivo com notas registadas, para comparar o desempenho de um ano com o anterior.',
      formula: 'notas positivas / notas lançadas; positiva = nota ≥ 5 (até à 6.ª) ou ≥ 10; média em % da escala da classe',
      source: 'notas, matriculas, turmas',
      period: 'todos os anos lectivos com notas',
      chart: 'bar',
      keywords: [],
      async run() {
        const rows = await query(SQL_ANOS);
        if (!rows.length) return { insufficientData: true, cards: [], rows: [] };
        const linhas = rows.map((r) => ({
          ano_letivo: String(r.ano_letivo),
          alunos: Number(r.alunos) || 0,
          notas: Number(r.notas) || 0,
          positivas_pct: pct(Number(r.positivas) || 0, Number(r.notas) || 0) ?? 0,
          media_pct: r.media_pct == null ? null : Math.round(Number(r.media_pct) * 10) / 10,
        }));
        const ultimo = linhas[linhas.length - 1];
        const anterior = linhas.length > 1 ? linhas[linhas.length - 2] : null;
        return {
          cards: [
            { label: `Notas positivas em ${ultimo.ano_letivo} (%)`, value: ultimo.positivas_pct },
            ...(anterior ? [
              { label: `Notas positivas em ${anterior.ano_letivo} (%)`, value: anterior.positivas_pct },
              { label: 'Variação (pontos percentuais)', value: Math.round((ultimo.positivas_pct - anterior.positivas_pct) * 10) / 10 },
            ] : [{ label: 'Anos lectivos com notas', value: linhas.length }]),
          ],
          chart: { type: 'bar', title: 'Notas positivas por ano lectivo (%)', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: l.ano_letivo, valor: l.positivas_pct })) },
          table: {
            columns: [
              { key: 'ano_letivo', label: 'Ano lectivo' },
              { key: 'alunos', label: 'Alunos' },
              { key: 'notas', label: 'Notas lançadas' },
              { key: 'positivas_pct', label: 'Positivas (%)' },
              { key: 'media_pct', label: 'Média (% da escala)' },
            ],
            rows: linhas,
          },
          rows: linhas,
          insightData: { anos: linhas.length },
        };
      },
    },

    indice_risco: {
      id: 'indice_risco',
      name: 'Índice de risco dos alunos',
      description: 'Índice de 0 a 100 por aluno, que junta negativas actuais, disciplinas perto do mínimo, descida da média entre trimestres e faltas injustificadas face ao limite. Ordena quem precisa de apoio primeiro.',
      formula: 'negativas 15 cada (até 45) + perto do mínimo 5 cada (até 15) + descida da média (10 ou 20) + faltas face ao limite (6, 12 ou 20); alto ≥ 50, médio ≥ 25',
      source: 'matriculas, turmas, notas, faltas, horarios',
      period: 'situação actual do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const classe = extractClasse(question);
        const [matrixAll, faltasRows, aulasRows] = await Promise.all([
          loadStudentAcademicMatrix(),
          query(decision.SQL_FALTAS_INJUSTIFICADAS),
          query(decision.SQL_AULAS_POR_SEMANA),
        ]);
        const matrix = matrixAll.filter((st) => classe === null || Number(st.classe) === classe);
        const riscos = decision.calcularRiscos(matrix, faltasRows, aulasRows);
        if (!riscos.length) return { insufficientData: true, cards: [], rows: [] };
        const conta = (n) => riscos.filter((r) => r.nivel === n).length;
        const porTurma = new Map();
        for (const r of riscos) {
          const t = porTurma.get(r.turma) || { etiqueta: r.turma, valor: 0 };
          if (r.nivel === 'alto') t.valor += 1;
          porTurma.set(r.turma, t);
        }
        const lista = riscos.filter((r) => r.nivel !== 'baixo');
        return {
          period: classe !== null ? `${classe}.ª classe · situação actual do ano lectivo` : undefined,
          individualData: true,
          cards: [
            { label: 'Risco alto', value: conta('alto') },
            { label: 'Risco médio', value: conta('médio') },
            { label: 'Risco baixo', value: conta('baixo') },
            { label: 'Alunos em risco alto (%)', value: pct(conta('alto'), riscos.length) ?? 0 },
          ],
          chart: { type: 'bar', title: 'Alunos em risco alto por turma', dataKey: 'valor', nameKey: 'etiqueta', data: [...porTurma.values()].sort((a, b) => b.valor - a.valor) },
          table: {
            columns: [
              { key: 'aluno', label: 'Aluno' },
              { key: 'turma', label: 'Turma' },
              { key: 'indice', label: 'Índice (0–100)' },
              { key: 'nivel', label: 'Nível' },
              { key: 'motivos', label: 'Motivos' },
            ],
            rows: lista.slice(0, 40),
          },
          rows: riscos,
          extra: { todos: riscos },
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
  // Índice de risco: quem precisa de apoio primeiro.
  if (/\b(indice de risco|risco alto|nivel de risco|em maior risco|mais em risco|precisa\w* de apoio primeiro|prioridade\w* de apoio|prioriza\w*)\b/.test(normalized)) return 'indice_risco';
  // Comparação entre anos lectivos.
  if (/\b(anos? lectivos?|anos? letivos?|ano (anterior|passado)|entre anos|comparar (os )?anos)\b/.test(normalized) &&
      !/\binscric/.test(normalized)) return 'comparacao_anos';
  // Evolução entre trimestres.
  if (/\b(evolucao|tendencia|compar\w* (os |entre )?trimestres|trimestre a trimestre|melhor(ou|aram)|pior(ou|aram)|a melhorar|a piorar|entre trimestres)\b/.test(normalized) &&
      !/\b(inscric|matricul|candidat)/.test(normalized)) return 'evolucao_trimestral';
  if (/\b(lancamento|lancad[oa]s?|lancar|em falta|por lancar|pendentes?|atrasad[oa]s?)\b/.test(normalized) &&
      /\b(notas?|provas?|avaliacoes|professor(es)?)\b/.test(normalized)) return 'lancamento_notas';
  if (/\b(assiduidade|faltas?)\b/.test(normalized) && /\b(turmas?|por aluno|justificad)/.test(normalized)) return 'assiduidade_por_turma';
  if (/\b(inscricoes|inscritos|matriculas|candidaturas)\b/.test(normalized) &&
      /\b(evolucao|por mes|mensal|ao longo|tendencia|crescimento)\b/.test(normalized)) return 'evolucao_inscricoes';
  return null;
}

module.exports = { build, matchInstitucional, SQL_LANCAMENTOS, calcularLancamentos, resumoLancamentos, calcularAssiduidade, PERIODOS };

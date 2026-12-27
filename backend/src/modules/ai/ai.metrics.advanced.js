/**
 * BI — análise de dados avançada (estatística, diagnóstico, cenários,
 * previsão experimental e modelo analítico). Os cálculos estão em
 * ai.analytics.js (funções puras); aqui ficam no formato das outras métricas
 * (cartões, gráfico, tabela) para o painel e para o Assistente de BI.
 */
const analytics = require('./ai.analytics');
const decision = require('./ai.decision');
const extra = require('./ai.metrics.extra');

const pct100 = (v) => (v === null || v === undefined ? '—' : Math.round(v * 1000) / 10);
const fmt = (v) => (typeof v === 'number' ? v.toLocaleString('pt-PT', { maximumFractionDigits: 1 }) : v);

/** Interpreta um cenário escrito em linguagem natural (para o assistente). */
function cenarioDaPergunta(question = '', disciplinas = []) {
  const q = String(question).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const numero = (re) => { const m = q.match(re); return m ? Number(m[1].replace(',', '.')) : null; };
  const porExtenso = { uma: 1, um: 1, duas: 2, dois: 2, tres: 3, quatro: 4, cinco: 5 };
  const negs = q.match(/\b(?:ate|com)\s+(\d|uma|um|duas|dois|tres|quatro|cinco)\s+negativas?\b/);
  if (/recuper/.test(q) && negs) {
    return { tipo: 'recuperar_negativas', max_negativas: porExtenso[negs[1]] || Number(negs[1]) };
  }
  const pct = numero(/(\d{1,3})\s*%/);
  if (pct !== null && /negativ/.test(q) && /recuper/.test(q)) return { tipo: 'reduzir_negativas_pct', percentagem: pct };
  const valores = numero(/(\d+(?:[.,]\d+)?)\s*valor/);
  const disc = disciplinas.find((d) => q.includes(String(d).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()));
  if (disc && valores) return { tipo: 'subir_disciplina', disciplina: disc, valores };
  if (/recuper/.test(q) && /negativ/.test(q)) return { tipo: 'recuperar_negativas', max_negativas: 1 };
  return null;
}

function build({ analyticsDb, timeout, loadStudentAcademicMatrix }) {
  const query = (sql) => analyticsDb.query({ sql, timeout }).then(([rows]) => rows);
  const matrizFiltrada = async (question, options = {}) => {
    const classe = options.classe ?? extra.extrairClasse(question);
    const todos = await loadStudentAcademicMatrix();
    return { classe, matrix: todos.filter((st) => classe === null || classe === undefined || Number(st.classe) === Number(classe)) };
  };

  /**
   * Faltas injustificadas por trimestre, se o calendário escolar do ano estiver definido
   * (tabela calendario_escolar). Sem calendário devolve null e o modelo não usa faltas.
   */
  const faltasDoCalendario = async () => {
    try {
      // Ano lectivo das notas em análise (o das matrículas activas com notas lançadas).
      const anos = await query(
        `SELECT MAX(t.ano_letivo) AS ano FROM turmas t
           INNER JOIN matriculas m ON m.turma_id = t.id AND m.status = 'ativa'
          WHERE EXISTS (SELECT 1 FROM notas n WHERE n.matricula_id = m.id)`
      );
      const ano = Number(anos[0] && anos[0].ano);
      if (!Number.isInteger(ano)) return null;
      const calendario = await query(
        `SELECT trimestre, DATE_FORMAT(data_inicio, '%Y-%m-%d') AS data_inicio, DATE_FORMAT(data_fim, '%Y-%m-%d') AS data_fim
           FROM calendario_escolar WHERE ano_letivo = ${ano} ORDER BY trimestre`
      );
      if (calendario.length !== 3) return null;
      const faltas = await query(
        `SELECT f.matricula_id, DATE_FORMAT(f.data_falta, '%Y-%m-%d') AS data_falta,
                CASE WHEN f.justificativa IS NULL OR f.justificativa = '' THEN 1 ELSE 0 END AS injustificada
           FROM faltas f INNER JOIN matriculas m ON m.id = f.matricula_id AND m.status = 'ativa'`
      );
      return analytics.faltasPorTrimestre(faltas, calendario);
    } catch (err) {
      if (err.code === 'ER_NO_SUCH_TABLE') return null;
      throw err;
    }
  };

  return {
    estatistica_descritiva: {
      id: 'estatistica_descritiva',
      name: 'Estatística descritiva das notas',
      description: 'Média, mediana, desvio padrão, quartis e distribuição das médias actuais dos alunos, no geral, por classe, por turma e por disciplina. Mostra a dispersão que a média esconde.',
      formula: 'média actual de cada aluno em % da escala (0–10 até à 6.ª, 0–20 a partir da 7.ª); desvio padrão amostral; quartis por interpolação linear',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'situação actual do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question, options = {}) {
        const { classe, matrix } = await matrizFiltrada(question, options);
        const e = analytics.estatisticaDescritiva(matrix);
        if (!e.alunos) return { insufficientData: true, cards: [], rows: [] };
        const g = e.geral;
        return {
          period: classe !== null && classe !== undefined ? `${classe}.ª classe · situação actual` : undefined,
          cards: [
            { label: 'Média (% da escala)', value: g.media },
            { label: 'Desvio padrão (pp)', value: g.desvio_padrao },
            { label: 'Mediana (% da escala)', value: g.mediana },
            { label: 'Alunos avaliados', value: g.n },
            { label: 'Intervalo interquartil (pp)', value: g.amplitude_interquartil },
            { label: 'Turmas heterogéneas', value: e.por_turma.filter((t) => t.heterogenea).length },
          ],
          chart: { type: 'bar', title: 'Distribuição das médias dos alunos', dataKey: 'valor', nameKey: 'etiqueta', data: e.distribuicao.map((d) => ({ etiqueta: d.etiqueta, valor: d.alunos })) },
          table: {
            columns: [
              { key: 'nome', label: 'Turma' }, { key: 'n', label: 'Alunos' }, { key: 'media', label: 'Média (%)' },
              { key: 'mediana', label: 'Mediana (%)' }, { key: 'desvio_padrao', label: 'Desvio padrão' },
              { key: 'minimo', label: 'Mín.' }, { key: 'maximo', label: 'Máx.' }, { key: 'com_negativas_pct', label: 'Com negativas (%)' },
            ],
            rows: e.por_turma,
          },
          rows: e.por_turma,
          extra: e,
        };
      },
    },

    diagnostico_desempenho: {
      id: 'diagnostico_desempenho',
      name: 'Diagnóstico do desempenho (faltas, turmas e disciplinas)',
      description: 'Relação entre faltas injustificadas e média (correlação de Pearson), turmas que se afastam das outras turmas da mesma classe e disciplinas que concentram as negativas.',
      formula: 'r de Pearson entre faltas injustificadas por aluno e média em % da escala; diferença padronizada (z) entre a turma e as outras turmas da classe, |z| ≥ 2 = diferença relevante',
      source: 'matriculas, turmas, notas, faltas',
      period: 'situação actual do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question, options = {}) {
        const [{ classe, matrix }, faltas] = await Promise.all([matrizFiltrada(question, options), query(decision.SQL_FALTAS_INJUSTIFICADAS)]);
        const d = analytics.diagnostico(matrix, faltas);
        if (!d.faltas_vs_media.n) return { insufficientData: true, cards: [], rows: [] };
        const fora = d.turmas.filter((t) => t.leitura !== 'em linha com a classe' && t.leitura !== 'única turma da classe');
        return {
          period: classe !== null && classe !== undefined ? `${classe}.ª classe · situação actual` : undefined,
          cards: [
            { label: 'Correlação faltas × média (r)', value: d.faltas_vs_media.r ?? 'Sem dados' },
            { label: 'Força da relação', value: d.faltas_vs_media.forca },
            { label: 'Média de quem tem faltas (%)', value: d.faltas_vs_media.media_com_faltas_pct ?? '—' },
            { label: 'Média de quem não tem faltas (%)', value: d.faltas_vs_media.media_sem_faltas_pct ?? '—' },
            { label: 'Turmas fora da linha da classe', value: fora.length },
            { label: 'Disciplina com mais negativas', value: d.disciplinas[0] ? `${d.disciplinas[0].disciplina} (${fmt(d.disciplinas[0].quota_pct)}%)` : '—' },
          ],
          chart: { type: 'bar', title: 'Diferença de cada turma face às outras turmas da classe (pp)', dataKey: 'valor', nameKey: 'etiqueta', data: d.turmas.filter((t) => t.diferenca_pp !== null).map((t) => ({ etiqueta: t.turma, valor: t.diferenca_pp })) },
          table: {
            columns: [
              { key: 'turma', label: 'Turma' }, { key: 'media_pct', label: 'Média (%)' }, { key: 'media_outras_turmas_pct', label: 'Outras turmas (%)' },
              { key: 'diferenca_pp', label: 'Diferença (pp)' }, { key: 'z', label: 'z' }, { key: 'leitura', label: 'Leitura' },
            ],
            rows: d.turmas,
          },
          rows: d.turmas,
          extra: d,
        };
      },
    },

    simulacao_cenario: {
      id: 'simulacao_cenario',
      name: 'Simulação de cenários («e se…»)',
      description: 'Aplica uma hipótese às médias actuais e recalcula a média geral, os alunos com negativas e quantos transitariam, com a regra de recurso do sistema.',
      formula: 'mesmos cálculos do painel sobre médias alteradas pela hipótese; diferença em pontos percentuais',
      source: 'matriculas, turmas, notas',
      period: 'situação actual do ano lectivo (projecção)',
      chart: 'bar',
      keywords: [],
      async run(question, options = {}) {
        const { matrix } = await matrizFiltrada(question, options);
        const disciplinas = [...new Set(matrix.flatMap((st) => (st.disciplinas || []).map((d) => d.disciplina)))];
        const cenario = options.cenario || cenarioDaPergunta(question, disciplinas);
        if (!cenario) {
          return { insufficientData: true, cards: [{ label: 'Cenários possíveis', value: Object.values(analytics.CENARIOS).join(' · ') }], rows: [] };
        }
        const s = analytics.simularCenario(matrix, cenario);
        const linha = (rotulo, k) => ({ indicador: rotulo, antes: s.antes[k], depois: s.depois[k] });
        const linhas = [
          linha('Média geral (% da escala)', 'media_geral_pct'),
          linha('Alunos com negativas (%)', 'com_negativas_pct'),
          linha('Transitariam sem negativas (%)', 'transitariam_pct'),
          linha('Com direito a recurso', 'recurso'),
          linha('Sem direito a recurso', 'sem_direito_recurso'),
        ];
        return {
          period: 'projecção sobre as médias actuais',
          cards: [
            { label: 'Cenário', value: s.cenario.descricao },
            { label: 'Alunos afectados', value: s.alunos_afectados },
            { label: 'Transitariam (antes → depois, %)', value: `${fmt(s.antes.transitariam_pct)} → ${fmt(s.depois.transitariam_pct)}` },
            { label: 'Com negativas (antes → depois, %)', value: `${fmt(s.antes.com_negativas_pct)} → ${fmt(s.depois.com_negativas_pct)}` },
          ],
          chart: { type: 'bar', title: 'Indicadores antes e depois do cenário (%)', dataKey: 'valor', nameKey: 'etiqueta',
            data: [
              { etiqueta: 'Transitariam — antes', valor: s.antes.transitariam_pct },
              { etiqueta: 'Transitariam — depois', valor: s.depois.transitariam_pct },
              { etiqueta: 'Com negativas — antes', valor: s.antes.com_negativas_pct },
              { etiqueta: 'Com negativas — depois', valor: s.depois.com_negativas_pct },
            ] },
          table: { columns: [{ key: 'indicador', label: 'Indicador' }, { key: 'antes', label: 'Antes' }, { key: 'depois', label: 'Depois' }], rows: linhas },
          rows: linhas,
          extra: s,
        };
      },
    },

    previsao_risco: {
      id: 'previsao_risco',
      name: 'Previsão experimental de negativas (regressão logística)',
      description: 'Modelo experimental treinado com os trimestres já fechados para estimar a probabilidade de cada aluno ter pelo menos uma negativa no trimestre seguinte. Avaliado por validação cruzada e comparado com uma regra simples.',
      formula: 'regressão logística com média, negativas, disciplinas perto do mínimo e descida da média do trimestre anterior (e faltas injustificadas do trimestre, quando o calendário escolar está definido); validação cruzada em 5 dobras',
      source: 'matriculas, turmas, notas, faltas, calendario_escolar',
      period: 'trimestres fechados do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question, options = {}) {
        const [{ matrix }, faltasPorTrimestre] = await Promise.all([matrizFiltrada(question, options), faltasDoCalendario()]);
        const m = analytics.modeloPreditivo(matrix, { faltasPorTrimestre });
        if (!m.disponivel) return { insufficientData: true, cards: [{ label: 'Modelo', value: m.motivo }], rows: [], extra: m };
        const lista = m.previsao_proximo_trimestre ? m.previsao_proximo_trimestre.alunos : [];
        return {
          period: `experimental · ${m.treino} → ${m.alvo}`,
          individualData: lista.length > 0,
          cards: [
            { label: 'Alunos com probabilidade ≥ 50%', value: lista.filter((a) => a.probabilidade_pct >= 50).length },
            { label: 'Exactidão na validação cruzada (%)', value: pct100(m.validacao.exactidao) },
            { label: 'Área sob a curva ROC (%)', value: pct100(m.validacao.auc) },
            { label: 'F1 do modelo (%)', value: pct100(m.validacao.f1) },
            { label: 'F1 da regra simples (%)', value: pct100(m.regra_simples.f1) },
            { label: 'Alunos usados no treino', value: m.alunos },
          ],
          chart: lista.length ? { type: 'bar', title: `Probabilidade de negativa no ${m.previsao_proximo_trimestre.trimestre}.º trimestre (%)`, dataKey: 'valor', nameKey: 'etiqueta', data: lista.slice(0, 12).map((a) => ({ etiqueta: a.aluno, valor: a.probabilidade_pct })) } : null,
          table: lista.length ? { columns: [{ key: 'aluno', label: 'Aluno' }, { key: 'turma', label: 'Turma' }, { key: 'probabilidade_pct', label: 'Probabilidade (%)' }], rows: lista.slice(0, 30) } : null,
          rows: lista,
          extra: m,
        };
      },
    },

    modelo_analitico: {
      id: 'modelo_analitico',
      name: 'Modelo analítico (esquema em estrela)',
      description: 'Estado das vistas do modelo dimensional (factos de avaliação, assiduidade e matrícula; dimensões aluno, turma, disciplina e tempo) e um exemplo de cubo: média por classe e trimestre.',
      formula: 'contagem de linhas de cada vista; média de media_trimestral/escala por classe × trimestre em bi_fact_avaliacao',
      source: 'vistas bi_fact_* e bi_dim_* (migração 007)',
      period: 'ano lectivo actual',
      chart: 'line',
      keywords: [],
      async run() {
        const VISTAS = ['bi_fact_avaliacao', 'bi_fact_assiduidade', 'bi_fact_matricula', 'bi_dim_aluno', 'bi_dim_turma', 'bi_dim_disciplina', 'bi_dim_tempo'];
        const estado = [];
        for (const v of VISTAS) {
          try {
            const [r] = await query(`SELECT COUNT(*) AS n FROM ${v}`);
            estado.push({ vista: v, tipo: v.includes('_fact_') ? 'facto' : 'dimensão', linhas: Number(r.n), disponivel: true });
          } catch (error) {
            estado.push({ vista: v, tipo: v.includes('_fact_') ? 'facto' : 'dimensão', linhas: null, disponivel: false });
          }
        }
        const prontas = estado.filter((e) => e.disponivel).length;
        let cubo = [];
        if (estado.find((e) => e.vista === 'bi_fact_avaliacao' && e.disponivel)) {
          cubo = await query(`SELECT t.classe, f.trimestre,
                                     ROUND(AVG(f.media_trimestral / f.escala_maxima * 100), 1) AS media_pct,
                                     ROUND(100 * SUM(f.positiva) / COUNT(*), 1) AS positivas_pct,
                                     COUNT(*) AS avaliacoes
                              FROM bi_fact_avaliacao f
                              INNER JOIN bi_dim_turma t ON t.turma_id = f.turma_id
                              WHERE f.media_trimestral IS NOT NULL AND t.ativo = 1
                              GROUP BY t.classe, f.trimestre
                              ORDER BY t.classe, f.trimestre`);
        }
        return {
          insufficientData: prontas === 0,
          cards: [
            { label: 'Vistas disponíveis', value: `${prontas} de ${VISTAS.length}` },
            { label: 'Avaliações (factos)', value: (estado.find((e) => e.vista === 'bi_fact_avaliacao') || {}).linhas ?? '—' },
            { label: 'Registos de assiduidade', value: (estado.find((e) => e.vista === 'bi_fact_assiduidade') || {}).linhas ?? '—' },
          ],
          chart: cubo.length ? { type: 'bar', title: 'Média por classe e trimestre (% da escala)', dataKey: 'valor', nameKey: 'etiqueta', data: cubo.map((c) => ({ etiqueta: `${c.classe}.ª · T${c.trimestre}`, valor: Number(c.media_pct) })) } : null,
          table: { columns: [{ key: 'vista', label: 'Vista' }, { key: 'tipo', label: 'Tipo' }, { key: 'linhas', label: 'Linhas' }], rows: estado },
          rows: estado,
          extra: { vistas: estado, cubo: cubo.map((c) => ({ classe: Number(c.classe), trimestre: Number(c.trimestre), media_pct: Number(c.media_pct), positivas_pct: Number(c.positivas_pct), avaliacoes: Number(c.avaliacoes) })) },
        };
      },
    },
  };
}

/** Perguntas que pedem estas análises (para o Assistente de BI). */
function matchAdvanced(normalized) {
  if (/\be se\b|\bsimula\w*\b|\bcenarios?\b|\bse (os|as) alunos?\b.*\brecuper/.test(normalized)) return 'simulacao_cenario';
  if (/\b(previs\w*|prever|preditiv\w*|probabilidade|regressao logistica|modelo preditivo)\b/.test(normalized)) return 'previsao_risco';
  if (/\b(correlac\w*|pearson)\b/.test(normalized)) return 'diagnostico_desempenho';
  if (/\b(porque|por que|causas?|diagnostic\w* (do|de) desempenho|turmas? (fora|abaixo|acima) (da|das))\b/.test(normalized) &&
      /\b(notas?|negativas?|desempenho|turmas?|resultados?)\b/.test(normalized)) return 'diagnostico_desempenho';
  if (/\b(desvio padrao|mediana|quartis?|dispersao|distribuicao (das|de) notas|estatistica\w*( descritiva)?|heterogene\w*)\b/.test(normalized)) return 'estatistica_descritiva';
  if (/\b(esquema em estrela|modelo (dimensional|analitico)|tabela de factos|cubo|data warehouse|armazem de dados)\b/.test(normalized)) return 'modelo_analitico';
  return null;
}

module.exports = { build, matchAdvanced, cenarioDaPergunta };

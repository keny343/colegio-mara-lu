const aiMetrics = require('../../../src/modules/ai/ai.metrics');
const annual = require('../../../src/modules/ai/ai.metrics.annual');
const narrative = require('../../../src/modules/ai/ai.bi.narrative');
const { calcularPautaFinal, categoriaResultado } = require('../../../src/utils/pautaFinal');
const auto = require('../../../src/modules/ai/ai.alerts.auto');

const notas6 = (mat, disc, v) => ['1PP', '1PT', '2PP', '2PT', '3PP', '3PT'].map((periodo) => ({ matricula_id: mat, disciplina_id: disc, periodo, nota: v }));

describe('Pauta final (mesmas regras para o ecrã e o BI)', () => {
  const disciplinas = [
    { id: 1, nome: 'Língua Portuguesa', disciplina_chave: 0 },
    { id: 2, nome: 'Matemática', disciplina_chave: 0 },
    { id: 3, nome: 'Física', disciplina_chave: 0 },
  ];
  const alunos = [1, 2, 3, 4, 5].map((id) => ({ matricula_id: id, aluno_nome: `Aluno ${id}` }));
  const notasTrim = [
    ...notas6(1, 1, 14), ...notas6(1, 2, 12), ...notas6(1, 3, 11), // aprovado
    ...notas6(2, 1, 12), ...notas6(2, 2, 8), ...notas6(2, 3, 11), // recurso (1 negativa)
    ...notas6(3, 1, 8), ...notas6(3, 2, 8), ...notas6(3, 3, 12), // LP + Mat → reprova
    ...notas6(4, 1, 12), ...notas6(4, 2, 12), // Física por lançar → incompleto
    ...notas6(5, 1, 12), ...notas6(5, 2, 9), ...notas6(5, 3, 12), // recurso com nota
  ];
  const pauta = calcularPautaFinal({
    serieClasse: 8, config: { exame_nacional: 0, defesa_final: 0 }, disciplinas, alunos, notasTrim,
    notasRec: [{ matricula_id: 5, disciplina_id: 2, nota: 11 }],
  });
  const r = (id) => pauta.find((p) => p.matricula_id === id).resultado;

  test('aplica recurso, reprovação directa e incompleto', () => {
    expect(r(1)).toBe('aprovado');
    expect(r(2)).toBe('recurso');
    expect(r(3)).toBe('reprovado');
    expect(r(4)).toBe('incompleto');
    expect(r(5)).toBe('aprovado_apos_recurso');
  });

  test('incompleto nunca conta como não transita', () => {
    expect(categoriaResultado('incompleto')).toBe('incompleto');
    expect(categoriaResultado('aprovado_apos_recurso')).toBe('transita');
    expect(categoriaResultado('reprovado_apos_recurso')).toBe('nao_transita');
    const c = annual.contar(pauta);
    expect(c).toMatchObject({ alunos: 5, transita: 2, recurso: 1, nao_transita: 1, incompleto: 1, decididos: 3 });
    expect(c.taxa_transicao).toBe(66.7);
  });
});

describe('Indicadores do ano — perguntas', () => {
  test.each([
    ['Quantos alunos transitam de classe?', 'resultados_finais'],
    ['Qual é a taxa de transição por turma?', 'resultados_finais'],
    ['Quantos alunos ficam em recurso na 9.ª classe?', 'resultados_finais'],
    ['Resultados finais por curso', 'resultados_finais'],
    ['Qual é a taxa de abandono?', 'movimento_matriculas'],
    ['Quantas transferências houve este ano?', 'movimento_matriculas'],
    ['Compara os cursos', 'comparacao_cursos'],
    ['Qual é o melhor curso?', 'comparacao_cursos'],
    ['Qual é a ocupação das vagas?', 'ocupacao_vagas'],
    ['Como estão distribuídos os alunos por curso?', 'alunos_por_curso'],
  ])('%s → %s', (pergunta, id) => {
    expect(aiMetrics.matchMetric(pergunta)?.id).toBe(id);
  });
});

describe('Indicadores do ano — cálculos com a base analítica simulada', () => {
  function fakeDb(respostas) {
    return { query: async ({ sql }) => {
      const r = respostas.find(([padrao]) => padrao.test(sql));
      return [r ? r[1] : []];
    } };
  }

  test('resultados_finais por turma, com narrativa', async () => {
    const db = fakeDb([
      [/FROM turmas t LEFT JOIN cursos/, [{ id: 10, nome: '8.ª A', serie_classe: 8, curso_id: null, curso: null, ano_letivo: 2026 }]],
      [/FROM turma_professores tp/, [{ turma_id: 10, id: 1, nome: 'Língua Portuguesa', disciplina_chave: 0 }, { turma_id: 10, id: 2, nome: 'Matemática', disciplina_chave: 0 }]],
      [/FROM matriculas m\s+INNER JOIN alunos/, [{ matricula_id: 1, turma_id: 10, aluno_nome: 'Ana' }, { matricula_id: 2, turma_id: 10, aluno_nome: 'Beto' }, { matricula_id: 3, turma_id: 10, aluno_nome: 'Caio' }]],
      [/FROM notas n/, [...notas6(1, 1, 12), ...notas6(1, 2, 12), ...notas6(2, 1, 8), ...notas6(2, 2, 8), ...notas6(3, 1, 12)]],
    ]);
    const m = annual.build({ analyticsDb: db, timeout: 1000, loadStudentAcademicMatrix: async () => [] });
    const r = await m.resultados_finais.run('Qual é a taxa de transição?');
    expect(r.extra.totais).toMatchObject({ alunos: 3, transita: 1, nao_transita: 1, incompleto: 1 });
    expect(r.rows[0]).toMatchObject({ grupo: '8.ª A', taxa_transicao: 50 });
    const txt = narrative.narrar({ metric: { id: 'resultados_finais', name: 'Resultados', period: 'ano lectivo actual' }, ...r }).reply;
    expect(txt).toContain('1 transita');
    expect(txt).toContain('não contam como reprovados');
  });

  test('movimento_matriculas calcula abandono e transferências', async () => {
    const db = fakeDb([[/GROUP BY m\.ano_letivo/, [
      { ano_letivo: 2026, status: 'ativa', classe: 7, curso: null, n: 18 },
      { ano_letivo: 2026, status: 'cancelada', classe: 7, curso: null, n: 1 },
      { ano_letivo: 2026, status: 'transferida', classe: 7, curso: null, n: 1 },
    ]]]);
    const m = annual.build({ analyticsDb: db, timeout: 1000, loadStudentAcademicMatrix: async () => [] });
    const r = await m.movimento_matriculas.run('taxa de abandono');
    const card = (l) => r.cards.find((c) => c.label === l).value;
    expect(card('Matrículas no ano')).toBe(20);
    expect(card('Taxa de abandono (%)')).toBe(5);
    expect(card('Taxa de transferência (%)')).toBe(5);
  });
});

describe('Monitorização automática', () => {
  const vermelho = { key: 'risco_alto_pct', label: 'Alunos em risco alto (%)', value: 16.1, meta: 'meta: até 10', estado: 'vermelho' };

  test('assinala os indicadores que passaram a vermelho', () => {
    const m = auto.montarMensagem([vermelho], ['negativas_pct'], 0);
    expect(m.titulo).toContain('1 indicador(es) a vermelho (1 novo(s))');
    expect(m.mensagem).toContain('16,1 (meta: até 10) — novo');
  });

  test('sem vermelhos nem alertas por confirmar, não notifica', () => {
    expect(auto.montarMensagem([], [], 0)).toBeNull();
    expect(auto.montarMensagem([], [], 3).mensagem).toContain('3 alerta(s)');
  });

  test('BI_ALERTAS_AUTO_DIAS=0 desliga', async () => {
    process.env.BI_ALERTAS_AUTO_DIAS = '0';
    expect(auto.intervaloDias()).toBe(0);
    expect(await auto.verificar()).toMatchObject({ executado: false, motivo: 'desligado' });
    delete process.env.BI_ALERTAS_AUTO_DIAS;
    expect(auto.intervaloDias()).toBe(7);
  });
});

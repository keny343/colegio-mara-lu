const aiMetrics = require('../../../src/modules/ai/ai.metrics');
const analyticsDb = require('../../../src/config/analyticsDatabase');

const outcome = (overrides = {}) => ({
  matricula_id: 1,
  aluno_id: 10,
  turma_id: 2,
  turma: '10.ª A',
  classe: 10,
  disciplina_id: 3,
  disciplina: 'Matemática',
  trimestre: 1,
  nota_parcial: 14,
  nota_trimestral: 5,
  professor_parcial_id: 7,
  professor_trimestral_id: 7,
  professor_parcial_nome: 'Professor A',
  professor_trimestral_nome: 'Professor A',
  lancamentos_registados: 2,
  ...overrides,
});

describe('AI metrics catalogue', () => {
  afterEach(() => jest.restoreAllMocks());

  test('identifica indicadores a partir de perguntas em linguagem natural', () => {
    expect(aiMetrics.matchMetric('Quantos alunos existem?')?.id).toBe('total_alunos');
    expect(aiMetrics.matchMetric('Como estão distribuídos os alunos por curso?')?.id).toBe('alunos_por_curso');
    expect(aiMetrics.matchMetric('Qual é a taxa de aprovação?')?.id).toBe('aproveitamento_global');
    expect(aiMetrics.matchMetric('Qual é o resumo executivo?')?.id).toBe('resumo_executivo');
    expect(aiMetrics.matchMetric('Qual é a cor do céu?')).toBeNull();
    expect(aiMetrics.matchMetric('Faz um panorama geral da escola')?.id).toBe('resumo_executivo');
    expect(aiMetrics.matchMetric('Como está o colegio?')?.id).toBe('resumo_executivo');
    expect(aiMetrics.matchMetric('Quantos estudantes temos?')?.id).toBe('total_alunos');
    expect(aiMetrics.matchMetric('Qual cadeira tem a média mais baixa?')?.id).toBe('media_por_disciplina');
    expect(aiMetrics.matchMetric('Qual a situacao das matriculas?')?.id).toBe('matriculas_por_estado');
    expect(aiMetrics.matchMetric('Compara o desempenho por turma')?.id).toBe('aproveitamento_global');
    expect(aiMetrics.matchMetric('Qual professor tem melhor aproveitamento?')?.id).toBe('desempenho_por_professor');
    expect(aiMetrics.matchMetric('Qual turma tem pior aproveitamento?')?.id).toBe('desempenho_por_turma');
  });

  test('lista definições claras para cada indicador', () => {
    const list = aiMetrics.listMetrics();
    expect(list.length).toBeGreaterThan(5);
    for (const metric of list) {
      expect(metric.name).toBeTruthy();
      expect(metric.description).toBeTruthy();
      expect(metric.formula).toBeTruthy();
      expect(metric.source).toBeTruthy();
      expect(metric.period).toBeTruthy();
    }
  });

  test('inclui estrutura e taxa real de aprovação trimestral no resumo executivo', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query')
      .mockResolvedValueOnce([[{ total: 3003 }]])
      .mockResolvedValueOnce([[{ total: 2900 }]])
      .mockResolvedValueOnce([[{ total: 20 }]])
      .mockResolvedValueOnce([[{ total: 3 }]])
      .mockResolvedValueOnce([[{ total: 10 }]])
      .mockResolvedValueOnce([[{ total: 29 }]])
      .mockResolvedValueOnce([[{ total: 2800 }]])
      .mockResolvedValueOnce([[{ total: 3003 }]])
      .mockResolvedValueOnce([[
        outcome({ nota_parcial: 14, nota_trimestral: 5 }),
        outcome({ matricula_id: 2, aluno_id: 11, nota_parcial: 12, nota_trimestral: 10 }),
        outcome({ matricula_id: 3, aluno_id: 12, nota_parcial: 9, nota_trimestral: null }),
      ]]);

    const result = await aiMetrics.runMetric('resumo_executivo');
    expect(result.cards.find((card) => card.label === 'Turmas activas').value).toBe(10);
    expect(result.cards.find((card) => card.label === 'Resultados trimestrais completos').value).toBe(2);
    expect(result.cards.find((card) => card.label === 'Aprovados por disciplina/trimestre').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Reprovados por disciplina/trimestre').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Taxa de aprovação trimestral (%)').value).toBe(50);
    expect(analyticsDb.query).toHaveBeenCalledTimes(9);
  });

  test('calcula aprovação por média trimestral, não por nota isolada, e conta incompletos à parte', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      outcome({ nota_parcial: 14, nota_trimestral: 5 }), // 9,5/20: reprovado
      outcome({ matricula_id: 2, turma_id: 2, aluno_id: 11, nota_parcial: 12, nota_trimestral: 10 }), // 11/20: aprovado
      outcome({ matricula_id: 3, turma_id: 2, aluno_id: 12, nota_parcial: 9, nota_trimestral: null }), // incompleto
      outcome({ matricula_id: 4, turma_id: 4, turma: 'Pré-escolar A', classe: 0, aluno_id: 13, nota_parcial: 7, nota_trimestral: 2 }), // 4,5/10: reprovado
    ]]);

    const result = await aiMetrics.runMetric('desempenho_por_turma');
    const turma = result.table.rows.find((row) => row.etiqueta.startsWith('10.ª A'));
    const pre = result.table.rows.find((row) => row.etiqueta.startsWith('Pré-escolar A'));
    expect(turma.resultados_completos).toBe(2);
    expect(turma.aprovados).toBe(1);
    expect(turma.reprovados).toBe(1);
    expect(turma.incompletos).toBe(1);
    expect(turma.taxa_aprovacao).toBe(50);
    expect(pre.reprovados).toBe(1);
    expect(pre.taxa_aprovacao).toBe(0);
  });

  test('taxa de aprovação trimestral exclui avaliações incompletas do denominador', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      outcome({ nota_parcial: 14, nota_trimestral: 5 }),
      outcome({ matricula_id: 2, nota_parcial: 12, nota_trimestral: 10 }),
      outcome({ matricula_id: 3, nota_parcial: 9, nota_trimestral: null }),
    ]]);

    const result = await aiMetrics.runMetric('taxa_notas_positivas');
    expect(result.cards.find((card) => card.label === 'Resultados incompletos').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Taxa de aprovação trimestral (%)').value).toBe(50);
  });

  test('compara disciplinas com média trimestral normalizada entre escalas diferentes', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      outcome({ disciplina_id: 1, disciplina: 'Matemática', classe: 10, nota_parcial: 14, nota_trimestral: 5 }),
      outcome({ matricula_id: 2, disciplina_id: 2, disciplina: 'Português', classe: 4, nota_parcial: 7, nota_trimestral: 2 }),
    ]]);

    const result = await aiMetrics.runMetric('media_por_disciplina');
    const math = result.table.rows.find((row) => row.etiqueta.startsWith('Matemática'));
    const portuguese = result.table.rows.find((row) => row.etiqueta.startsWith('Português'));
    expect(math.valor).toBe(47.5);
    expect(portuguese.valor).toBe(45);
  });

  test('só atribui resultado ao professor quando ele lançou as duas avaliações', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      outcome(),
      outcome({ matricula_id: 2, professor_trimestral_id: 8, professor_trimestral_nome: 'Professor B' }),
    ]]);

    const result = await aiMetrics.runMetric('desempenho_por_professor');
    expect(result.table.rows).toHaveLength(1);
    expect(result.table.rows[0].etiqueta).toContain('Professor A');
    expect(result.cards.find((card) => card.label === 'Resultados não atribuíveis').value).toBe(1);
  });

  test('compara os três trimestres com base nas médias completas', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      outcome({ trimestre: 1, nota_parcial: 14, nota_trimestral: 5 }),
      outcome({ matricula_id: 2, trimestre: 2, nota_parcial: 12, nota_trimestral: 10 }),
      outcome({ matricula_id: 3, trimestre: 3, nota_parcial: 9, nota_trimestral: null }),
    ]]);

    const result = await aiMetrics.runMetric('actividade_periodos');
    expect(result.table.rows).toHaveLength(3);
    expect(result.table.rows[0].media_percentual).toBe(47.5);
    expect(result.table.rows[1].taxa_aprovacao).toBe(100);
    expect(result.table.rows[2].resultados_completos).toBe(0);
  });

  test('avalia o aluno pelo resultado em todas as disciplinas até ao segundo trimestre', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      outcome({ matricula_id: 1, aluno_id: 10, disciplina_id: 1, disciplina: 'Matemática', trimestre: 1, nota_parcial: 14, nota_trimestral: 10 }),
      outcome({ matricula_id: 1, aluno_id: 10, disciplina_id: 1, disciplina: 'Matemática', trimestre: 2, nota_parcial: 10, nota_trimestral: 10 }),
      outcome({ matricula_id: 1, aluno_id: 10, disciplina_id: 2, disciplina: 'Português', trimestre: 1, nota_parcial: 12, nota_trimestral: 12 }),
      outcome({ matricula_id: 1, aluno_id: 10, disciplina_id: 2, disciplina: 'Português', trimestre: 2, nota_parcial: 12, nota_trimestral: 12 }),
      outcome({ matricula_id: 2, aluno_id: 11, disciplina_id: 1, disciplina: 'Matemática', trimestre: 1, nota_parcial: 12, nota_trimestral: 12 }),
      outcome({ matricula_id: 2, aluno_id: 11, disciplina_id: 1, disciplina: 'Matemática', trimestre: 2, nota_parcial: 8, nota_trimestral: 8 }),
      outcome({ matricula_id: 2, aluno_id: 11, disciplina_id: 2, disciplina: 'Português', trimestre: 1, nota_parcial: 12, nota_trimestral: 12 }),
      outcome({ matricula_id: 2, aluno_id: 11, disciplina_id: 2, disciplina: 'Português', trimestre: 2, nota_parcial: 6, nota_trimestral: 6 }),
    ]]);

    const result = await aiMetrics.runMetric('aproveitamento_global', 'Compara as turmas até ao segundo trimestre');
    expect(result.cards.find((card) => card.label === 'Período analisado').value).toContain('Até ao 2.º trimestre');
    expect(result.cards.find((card) => card.label === 'Aprovados em todas as disciplinas').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Não aprovados em todas as disciplinas').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Taxa global de aprovação (%)').value).toBe(50);
  });

  test('usa apenas o trimestre explicitamente solicitado', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      outcome({ trimestre: 1 }),
      outcome({ matricula_id: 2, aluno_id: 11, trimestre: 2, nota_parcial: 8, nota_trimestral: 8 }),
    ]]);

    const result = await aiMetrics.runMetric('aproveitamento_global', 'Aproveitamento no primeiro trimestre');
    expect(result.cards.find((card) => card.label === 'Período analisado').value).toBe('1.º trimestre');
    expect(result.cards.find((card) => card.label === 'Aprovados em todas as disciplinas').value).toBe(1);
  });

  test('falha de forma controlada sem ligação analítica', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(false);
    await expect(aiMetrics.runMetric('total_alunos')).rejects.toMatchObject({
      code: 'ANALYTICS_DB_NOT_CONFIGURED',
      status: 503,
    });
  });

  test('calcula total de alunos com SQL determinístico', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[{ total: 42 }]]);
    const result = await aiMetrics.runMetric('total_alunos');
    expect(result.metric.id).toBe('total_alunos');
    expect(result.cards[0].value).toBe(42);
    expect(result.generatedAt).toBeTruthy();
  });
});

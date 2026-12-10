const aiMetrics = require('../../../src/modules/ai/ai.metrics');
const analyticsDb = require('../../../src/config/analyticsDatabase');

describe('AI metrics catalogue', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('identifica indicadores a partir de perguntas em linguagem natural', () => {
    expect(aiMetrics.matchMetric('Quantos alunos existem?')?.id).toBe('total_alunos');
    expect(aiMetrics.matchMetric('Como estão distribuídos os alunos por curso?')?.id).toBe('alunos_por_curso');
    expect(aiMetrics.matchMetric('Qual é a taxa de aprovação?')?.id).toBe('taxa_notas_positivas');
    expect(aiMetrics.matchMetric('Qual é o resumo executivo?')?.id).toBe('resumo_executivo');
    expect(aiMetrics.matchMetric('Qual é a cor do céu?')).toBeNull();
    expect(aiMetrics.matchMetric('Faz um panorama geral da escola')?.id).toBe('resumo_executivo');
    expect(aiMetrics.matchMetric('Como está o colegio?')?.id).toBe('resumo_executivo');
    expect(aiMetrics.matchMetric('Quantos estudantes temos?')?.id).toBe('total_alunos');
    expect(aiMetrics.matchMetric('Qual cadeira tem a média mais baixa?')?.id).toBe('media_por_disciplina');
    expect(aiMetrics.matchMetric('Qual a situacao das matriculas?')?.id).toBe('matriculas_por_estado');
    expect(aiMetrics.matchMetric('Compara o desempenho por turma')?.id).toBe('desempenho_por_turma');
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

  test('inclui estrutura escolar e aproveitamento no resumo executivo', async () => {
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
      .mockResolvedValueOnce([[{ total: 1000, positivas: 720 }]]);

    const result = await aiMetrics.runMetric('resumo_executivo');

    expect(result.cards.find((card) => card.label === 'Turmas activas').value).toBe(10);
    expect(result.cards.find((card) => card.label === 'Taxa de notas positivas (%)').value).toBe(72);
    expect(result.cards.find((card) => card.label === 'Lançamentos de notas').value).toBe(1000);
    expect(result.chart.data).toHaveLength(8);
    expect(analyticsDb.query).toHaveBeenCalledTimes(9);
  });

  test('calcula e apresenta desempenho comparativo por turma', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      {
        turma_id: 1,
        etiqueta: '10.ª A',
        classe: 10,
        lancamentos: 20,
        aproveitamento_percentual: 76.5,
        positivas: 15,
        negativas: 5,
      },
    ]]);

    const result = await aiMetrics.runMetric('desempenho_por_turma');
    expect(result.cards.find((card) => card.label === 'Melhor turma').value).toBe('10.ª A');
    expect(result.chart.data[0].valor).toBe(76.5);
    expect(result.table.rows[0].positivas).toBe(15);
    expect(result.insufficientData).toBe(false);
  });

  test('calcula desempenho agregado por professor sem expor alunos', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      {
        professor_id: 7,
        etiqueta: 'Professor de Matemática',
        lancamentos: 18,
        aproveitamento_percentual: 68.25,
        positivas: 12,
        negativas: 6,
      },
    ]]);

    const result = await aiMetrics.runMetric('desempenho_por_professor');
    expect(result.cards.find((card) => card.label === 'Professores analisados').value).toBe(1);
    expect(result.table.rows[0].aproveitamento_percentual).toBe(68.25);
    expect(result.table.rows[0]).not.toHaveProperty('aluno_id');
  });

  test('compara médias percentuais normalizadas entre períodos', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      { etiqueta: '1PP', valor: 120, media_percentual: 61.5 },
      { etiqueta: '1PT', valor: 110, media_percentual: 67.25 },
    ]]);

    const result = await aiMetrics.runMetric('actividade_periodos');
    expect(result.chart.dataKey).toBe('media_percentual');
    expect(result.chart.data[1].media_percentual).toBe(67.25);
    expect(result.cards.find((card) => card.label === 'Melhor média percentual').value).toBe(67.25);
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

  test('calcula taxa de notas positivas e marca dados insuficientes', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[{ total: 0, positivas: 0 }]]);

    const result = await aiMetrics.runMetric('taxa_notas_positivas');
    expect(result.insufficientData).toBe(true);
    expect(result.cards.find((card) => card.label.includes('Taxa')).value).toBe('Sem dados');
  });
});

const aiBi = require('../../../src/modules/ai/ai.bi');
const aiMetrics = require('../../../src/modules/ai/ai.metrics');
const analyticsDb = require('../../../src/config/analyticsDatabase');

describe('Assistente BI', () => {
  const originalEnabled = process.env.OPENAI_ENABLED;
  const originalKey = process.env.OPENAI_API_KEY;

  afterEach(() => {
    if (originalEnabled === undefined) delete process.env.OPENAI_ENABLED;
    else process.env.OPENAI_ENABLED = originalEnabled;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    jest.restoreAllMocks();
  });

  test('não inventa números quando a ligação analítica falta', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(false);
    const result = await aiBi.reply({ message: 'Qual é o total de alunos?' });
    expect(result.mode).toBe('mock');
    expect(result.reply).toMatch(/DB_ANALYTICS_|colegio_bi|não apresento números inventados/i);
    expect(result.visuals).toBeNull();
  });

  test('devolve indicador determinístico com cartões e gráfico', async () => {
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(aiMetrics, 'matchMetric').mockReturnValue(aiMetrics.METRICS.alunos_por_curso);
    jest.spyOn(aiMetrics, 'runMetric').mockResolvedValue({
      metric: {
        id: 'alunos_por_curso',
        name: 'Distribuição de alunos por curso',
        description: 'desc',
        formula: 'f',
        source: 'matriculas',
        period: 'actual',
      },
      generatedAt: '2026-03-06T12:00:00.000Z',
      cards: [{ label: 'Informática', value: 12 }],
      chart: {
        type: 'bar',
        title: 'Alunos por curso',
        dataKey: 'valor',
        nameKey: 'etiqueta',
        data: [{ etiqueta: 'Informática', valor: 12 }],
      },
      table: {
        columns: [{ key: 'etiqueta', label: 'Curso' }, { key: 'valor', label: 'Alunos' }],
        rows: [{ etiqueta: 'Informática', valor: 12 }],
      },
      insufficientData: false,
      rowCount: 1,
    });

    const result = await aiBi.reply({ message: 'distribuição por curso' });
    expect(result.mode).toBe('deterministic');
    expect(result.reply).toContain('Distribuição de alunos por curso');
    expect(result.visuals.cards[0].value).toBe(12);
    expect(result.visuals.chart.type).toBe('bar');
  });

  test('lista indicadores quando a pergunta não corresponde', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    const result = await aiBi.reply({ message: 'Qual é a melhor estratégia de marketing?' });
    expect(result.mode).toBe('deterministic');
    expect(result.reply).toContain('Não identifiquei um indicador');
    expect(result.availableMetrics.length).toBeGreaterThan(0);
  });
});

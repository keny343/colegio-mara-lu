const { buildInsights } = require('../../../src/modules/ai/ai.insights');

describe('BI automatic insights', () => {
  test('analisa completude e explica o denominador do resumo executivo', () => {
    const insights = buildInsights({
      metric: { id: 'resumo_executivo' },
      cards: [
        { label: 'Alunos registados', value: 1000 },
        { label: 'Alunos activos', value: 750 },
        { label: 'Resultados trimestrais completos', value: 1800 },
        { label: 'Resultados incompletos', value: 200 },
      ],
      insufficientData: false,
    });

    expect(insights.some((item) => item.title === 'Registos de alunos activos' && item.detail.includes('75%'))).toBe(true);
    expect(insights.some((item) => item.title === 'Completude das avaliações' && item.detail.includes('90%'))).toBe(true);
    expect(insights.some((item) => item.title === 'Como interpretar a taxa' && item.type === 'caution')).toBe(true);
    expect(insights.some((item) => item.title === 'Completar os lançamentos' && item.type === 'recommendation')).toBe(true);
  });

  test('gera conclusões prudentes para o diagnóstico integrado', () => {
    const insights = buildInsights({
      metric: { id: 'diagnostico_integrado' },
      cards: [
        { label: 'Resultados académicos completos', value: 11 },
        { label: 'Resultados académicos incompletos', value: 2 },
        { label: 'Aprovados por disciplina/trimestre', value: 5 },
        { label: 'Taxa de aprovação dos resultados (%)', value: 45.5 },
      ],
      insightData: {
        minimumSample: 5,
        comparableGroups: 2,
        belowThresholdGroups: 1,
        best: { etiqueta: '10.ª classe · Matemática · 1.º trimestre', taxa_aprovacao: 100, resultados_completos: 5 },
        worst: { etiqueta: '10.ª classe · Português · 1.º trimestre', taxa_aprovacao: 0, resultados_completos: 5 },
      },
      insufficientData: false,
    });

    expect(insights.some((item) => item.title === 'Maior taxa observada em grupo comparável')).toBe(true);
    expect(insights.some((item) => item.title === 'Menor taxa observada em grupo comparável')).toBe(true);
    expect(insights.some((item) => item.title === 'Amostras pequenas' && item.detail.includes('não é uma regra escolar'))).toBe(true);
    expect(insights.some((item) => item.title === 'Causas ainda não demonstradas')).toBe(true);
    expect(insights.some((item) => item.title === 'Limite da cobertura académica')).toBe(true);
  });

  test('separa avaliações em falta e currículos não confirmados do resultado global', () => {
    const insights = buildInsights({
      metric: { id: 'aproveitamento_global' },
      cards: [
        { label: 'Alunos avaliáveis', value: 20 },
        { label: 'Alunos com resultado positivo', value: 12 },
        { label: 'Alunos com resultado negativo', value: 8 },
        { label: 'Alunos com avaliações em falta', value: 3 },
        { label: 'Alunos em turmas sem currículo confirmado', value: 2 },
        { label: 'Taxa global de aprovação (%)', value: 60 },
      ],
      insufficientData: false,
    });

    expect(insights.find((item) => item.title === 'Resultado global dos alunos avaliáveis').detail).toContain('60%');
    expect(insights.some((item) => item.title === 'Avaliações em falta' && item.type === 'warning')).toBe(true);
    expect(insights.some((item) => item.title === 'Currículo por confirmar' && item.type === 'warning')).toBe(true);
    expect(insights.some((item) => item.title === 'Validar o currículo das turmas')).toBe(true);
  });

  test('compara turmas apenas quando existem denominadores completos', () => {
    const insights = buildInsights({
      metric: { id: 'desempenho_por_turma' },
      rows: [
        { etiqueta: '10.ª A — 1.º trimestre', taxa_aprovacao: 80, resultados_completos: 10, incompletos: 2 },
        { etiqueta: '10.ª B — 1.º trimestre', taxa_aprovacao: 50, resultados_completos: 8, incompletos: 1 },
        { etiqueta: '10.ª C — 1.º trimestre', taxa_aprovacao: null, resultados_completos: 0, incompletos: 4 },
      ],
      insufficientData: false,
    });

    expect(insights.find((item) => item.title === 'Maior taxa observada').detail).toContain('10.ª A');
    expect(insights.find((item) => item.title === 'Menor taxa observada').detail).toContain('10.ª B');
    expect(insights.some((item) => item.detail.includes('12 resultados incompletos'))).toBe(false);
    expect(insights.some((item) => item.detail.includes('3 resultados incompletos'))).toBe(true);
  });

  test('não transforma taxa de resultados por professor em avaliação de qualidade docente', () => {
    const insights = buildInsights({
      metric: { id: 'desempenho_por_professor' },
      cards: [{ label: 'Resultados não atribuíveis', value: 5 }],
      rows: [
        { etiqueta: 'Professor A — 1.º trimestre', taxa_aprovacao: 90, resultados_completos: 20 },
        { etiqueta: 'Professor B — 1.º trimestre', taxa_aprovacao: 60, resultados_completos: 10 },
      ],
      insufficientData: false,
    });

    expect(insights.some((item) => item.title === 'Limite desta análise' && item.detail.includes('não mede causalidade'))).toBe(true);
    expect(insights.some((item) => item.title === 'Lançamentos sem atribuição consistente')).toBe(true);
    expect(insights.some((item) => item.title === 'Completar a atribuição dos lançamentos')).toBe(true);
  });

  test('só descreve evolução quando existem pelo menos dois trimestres com resultados', () => {
    const insights = buildInsights({
      metric: { id: 'actividade_periodos' },
      rows: [
        { trimestre: 1, etiqueta: '1.º trimestre', media_percentual: 45, resultados_completos: 10, incompletos: 1 },
      ],
      insufficientData: false,
    });

    expect(insights.some((item) => item.title === 'Tendência não calculável')).toBe(true);
    expect(insights.some((item) => item.title === 'Variação entre períodos')).toBe(false);
  });

  test('assinala falta de dados sem criar uma conclusão positiva ou negativa', () => {
    const insights = buildInsights({
      metric: { id: 'aproveitamento_global' },
      cards: [],
      rows: [],
      insufficientData: true,
    });

    expect(insights).toHaveLength(1);
    expect(insights[0].type).toBe('warning');
    expect(insights[0].detail).toContain('Não interprete a ausência de dados');
  });
});

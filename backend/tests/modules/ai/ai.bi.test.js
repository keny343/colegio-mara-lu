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

  test('inclui leituras automáticas calculadas a partir dos resultados verificados', async () => {
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(aiMetrics, 'matchMetric').mockReturnValue(aiMetrics.METRICS.aproveitamento_global);
    jest.spyOn(aiMetrics, 'runMetric').mockResolvedValue({
      metric: {
        id: 'aproveitamento_global',
        name: 'Aproveitamento académico por período',
        description: 'desc',
        formula: 'positivos / avaliáveis',
        source: 'matriculas + notas',
        period: '1.º trimestre',
      },
      generatedAt: '2026-12-13T12:00:00.000Z',
      cards: [
        { label: 'Alunos avaliáveis', value: 20 },
        { label: 'Alunos com resultado positivo', value: 12 },
        { label: 'Alunos com resultado negativo', value: 8 },
        { label: 'Alunos com avaliações em falta', value: 3 },
        { label: 'Alunos em turmas sem currículo confirmado', value: 2 },
        { label: 'Taxa global de aprovação (%)', value: 60 },
      ],
      chart: null,
      table: { columns: [], rows: [] },
      insufficientData: false,
      rowCount: 20,
    });

    const result = await aiBi.reply({ message: 'Qual é a taxa de aprovação no 1.º trimestre?' });

    expect(result.visuals.insights).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Resultado global dos alunos avaliáveis' }),
      expect.objectContaining({ title: 'Avaliações em falta' }),
      expect.objectContaining({ title: 'Currículo por confirmar' }),
    ]));
    expect(result.reply).toContain('**Avaliações em falta:**');
    expect(result.reply).toContain('**O que sugiro:**');
  });

  test('continua a métrica BI anterior quando o utilizador altera o trimestre', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    const runMetric = jest.spyOn(aiMetrics, 'runMetric').mockResolvedValue({
      metric: {
        id: 'aproveitamento_global',
        name: 'Aproveitamento académico por período',
        description: 'desc',
        formula: 'f',
        source: 'notas',
        period: '2.º trimestre',
      },
      generatedAt: '2026-12-13T12:00:00.000Z',
      cards: [{ label: 'Taxa', value: 75 }],
      chart: null,
      table: null,
      insufficientData: false,
      rowCount: 0,
    });

    const result = await aiBi.reply({
      message: 'E no 2.º trimestre?',
      history: [{ role: 'user', content: 'Qual é o aproveitamento global no 1.º trimestre?' }],
    });

    expect(result.mode).toBe('deterministic');
    expect(runMetric).toHaveBeenCalledWith('aproveitamento_global', expect.stringContaining('2 trimestre'));
    expect(runMetric.mock.calls[0][1]).not.toMatch(/1 trimestre/);
  });

  test('encaminha investigações gerais para o diagnóstico integrado e preserva o resumo executivo', () => {
    expect(aiMetrics.matchMetric('Investiga a situação geral do colégio e apresenta conclusões')?.id)
      .toBe('diagnostico_integrado');
    expect(aiMetrics.matchMetric('Quero o resumo executivo')?.id).toBe('resumo_executivo');
  });

  test('lista indicadores quando a pergunta não corresponde', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    const result = await aiBi.reply({ message: 'Qual é a melhor estratégia de marketing?' });
    expect(result.mode).toBe('deterministic');
    expect(result.reply).toContain('Não consegui ligar');
    expect(result.availableMetrics.length).toBeGreaterThan(0);
  });

  describe('memória da conversa', () => {
    const payload = {
      metric: { id: 'melhor_aluno_classe', name: 'Melhores alunos', description: 'd', formula: 'f', source: 's', period: 'p' },
      generatedAt: '2026-12-22T00:00:00.000Z',
      cards: [],
      table: null,
      chart: null,
    };

    test('retoma o último indicador e a classe quando a pergunta original saiu do histórico', async () => {
      delete process.env.OPENAI_ENABLED;
      jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
      const runMetric = jest.spyOn(aiMetrics, 'runMetric').mockResolvedValue(payload);

      const result = await aiBi.reply({
        message: 'E no 2.º trimestre?',
        history: [],
        context: { state: { classe: 10, trimestre: 2, metric: 'melhor_aluno_classe' } },
      });

      expect(result.metric.id).toBe('melhor_aluno_classe');
      expect(runMetric).toHaveBeenCalledWith('melhor_aluno_classe', expect.stringContaining('10.ª classe'));
    });

    test('uma pergunta nova não herda o indicador anterior', async () => {
      delete process.env.OPENAI_ENABLED;
      jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
      const runMetric = jest.spyOn(aiMetrics, 'runMetric').mockResolvedValue(payload);

      const result = await aiBi.reply({
        message: 'Qual é a cor favorita do director?',
        history: [],
        context: { state: { metric: 'melhor_aluno_classe' } },
      });

      expect(result.reply).toContain('Não consegui ligar');
      expect(runMetric).not.toHaveBeenCalled();
    });

    test.each(['oque isso significa', 'O que isso significa?', 'explica', 'não percebi', 'Isso é bom?'])(
      '«%s» explica o último indicador em vez de pedir um novo',
      async (message) => {
        delete process.env.OPENAI_ENABLED;
        jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
        const runMetric = jest.spyOn(aiMetrics, 'runMetric').mockResolvedValue(payload);

        const result = await aiBi.reply({
          message,
          history: [],
          context: { state: { classe: 10, metric: 'melhor_aluno_classe' } },
        });

        expect(result.reply).not.toContain('Não consegui ligar');
        expect(result.reply).toContain('**Melhores alunos**');
        expect(runMetric).toHaveBeenCalledWith('melhor_aluno_classe', expect.stringContaining('10.ª classe'));
      }
    );

    test('sem indicador anterior, «o que isso significa» continua a pedir um indicador', async () => {
      delete process.env.OPENAI_ENABLED;
      jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
      const result = await aiBi.reply({ message: 'o que isso significa', history: [], context: { state: {} } });
      expect(result.reply).toContain('Não consegui ligar');
    });

    test('perguntas completas não são confundidas com pedidos de explicação', () => {
      expect(aiBi.isExplanationRequest('Quantos alunos activos existem?')).toBe(false);
      expect(aiBi.isExplanationRequest('Explica a taxa de aprovação da 10.ª classe por turma e por disciplina no segundo trimestre de forma detalhada')).toBe(false);
    });
  });

  describe('leituras automáticas do resumo executivo', () => {
    const base = (registered) => ({
      metric: { id: 'resumo_executivo' },
      cards: [
        { label: 'Alunos registados', value: registered },
        { label: 'Alunos activos', value: 1 },
        { label: 'Resultados trimestrais completos', value: 8 },
        { label: 'Resultados incompletos', value: 0 },
      ],
    });

    test('avisa quando há poucos alunos e não usa linguagem técnica', () => {
      const insights = aiBi.buildInsights(base(2));
      const text = JSON.stringify(insights);
      expect(insights[0].title).toBe('Poucos dados');
      expect(text).toContain('Com apenas 2 alunos registados');
      expect(text).not.toMatch(/ativo = 1|campo|aluno-disciplina-trimestre/);
    });

    test('sem aviso quando há alunos suficientes', () => {
      const insights = aiBi.buildInsights(base(300));
      expect(insights.map((i) => i.title)).not.toContain('Poucos dados');
    });
  });
});

describe('Assistente BI — significado dos cartões e grafia', () => {
  const { toAngolanPortuguese } = require('../../../src/modules/ai/ai.language');

  test('o contexto enviado à IA explica o que cada valor quer dizer', () => {
    const text = aiBi.formatMetricContext({
      metric: { name: 'Resumo executivo', description: 'd', formula: 'f', source: 's', period: 'p' },
      generatedAt: 'agora',
      cards: [{ label: 'Alunos activos', value: 1 }, { label: 'Matrículas activas', value: 1 }],
    });
    expect(text).toContain('os que frequentam o ano lectivo');
    expect(text).toContain('Só estes estão matriculados');
  });

  test('corrige a grafia brasileira mais comum sem estragar outras palavras', () => {
    expect(toAngolanPortuguese('Efetivamente, o aluno ativo está na direção atual.'))
      .toBe('Efectivamente, o aluno activo está na direcção actual.');
    expect(toAngolanPortuguese('Resultado negativo, relativo e positivo; educação e relação.'))
      .toBe('Resultado negativo, relativo e positivo; educação e relação.');
    expect(toAngolanPortuguese('Acesse o portal.')).toBe('Aceda ao portal.');
    expect(toAngolanPortuguese('Ver `ativo = 1`')).toBe('Ver `ativo = 1`');
  });
});

describe('Assistente BI — conversa livre', () => {
  const aiEngine = require('../../../src/modules/ai/ai.engine');
  const payload = {
    metric: { id: 'aproveitamento_global', name: 'Aproveitamento académico por período', description: 'd', formula: 'f', source: 's', period: 'p' },
    generatedAt: '2026-12-22T00:00:00.000Z',
    cards: [{ label: 'Resultados incompletos', value: 0 }],
    table: { rows: [{ turma: '10A', taxa: 100 }] },
    chart: null,
  };

  afterEach(() => jest.restoreAllMocks());

  test('sem indicador directo, conversa e calcula com a ferramenta; devolve o gráfico do último cálculo', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(aiEngine, 'isEnabled').mockReturnValue(true);
    const runMetric = jest.spyOn(aiMetrics, 'runMetric').mockResolvedValue(payload);
    const respond = jest.spyOn(aiEngine, 'respondWithTools').mockImplementation(async ({ tools, execute, instructions }) => {
      expect(tools[0].name).toBe('calcular_indicador');
      expect(instructions).toContain('aproveitamento_global');
      const out = JSON.parse(await execute('calcular_indicador', JSON.stringify({ indicador: 'aproveitamento_global', ambito: '10.ª classe' })));
      expect(out.valores).toEqual([{ 'Resultados incompletos': 0 }]);
      expect(out.significado[0]).toContain('Incompleto não é reprovado');
      return { text: 'A turma 10A está com bom aproveitamento atual.', toolsUsed: ['calcular_indicador'], usage: {} };
    });

    const result = await aiBi.reply({ message: 'O que devo fazer para melhorar os resultados?', history: [] });

    expect(respond).toHaveBeenCalled();
    expect(runMetric).toHaveBeenCalledWith('aproveitamento_global', expect.stringContaining('10.ª classe'));
    expect(result.reply).toContain('actual');
    expect(result.visuals.table.rows).toHaveLength(1);
    expect(result.metric.id).toBe('aproveitamento_global');
  });

  test('a ferramenta recusa indicadores fora do catálogo', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(aiEngine, 'isEnabled').mockReturnValue(true);
    const runMetric = jest.spyOn(aiMetrics, 'runMetric');
    jest.spyOn(aiEngine, 'respondWithTools').mockImplementation(async ({ execute }) => {
      const out = JSON.parse(await execute('calcular_indicador', { indicador: 'DROP TABLE alunos' }));
      expect(out.erro).toBe('indicador_desconhecido');
      return { text: 'Não tenho esse indicador.', toolsUsed: [] };
    });

    const result = await aiBi.reply({ message: 'Quanto custa o almoço na cantina?', history: [] });
    expect(runMetric).not.toHaveBeenCalled();
    expect(result.visuals).toBeNull();
  });

  test('dados que o sistema não regista (propinas) têm resposta honesta, sem números', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(aiEngine, 'isEnabled').mockReturnValue(false);
    const result = await aiBi.reply({ message: 'Quantos alunos têm propinas em atraso?', history: [] });
    expect(result.reply).toContain('não regista propinas');
  });

  test('se a conversa falhar, volta à lista de indicadores sem inventar números', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(aiEngine, 'isEnabled').mockReturnValue(true);
    jest.spyOn(aiEngine, 'respondWithTools').mockRejectedValue(Object.assign(new Error('x'), { code: 'OPENAI_TIMEOUT' }));
    jest.spyOn(console, 'error').mockImplementation(() => {});

    const result = await aiBi.reply({ message: 'Fala-me do colégio', history: [] });
    expect(result.reply).toContain('Não consegui ligar');
  });

  test('sem IA, cumprimentos têm resposta própria', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(aiEngine, 'isEnabled').mockReturnValue(false);
    expect((await aiBi.reply({ message: 'Obrigado', history: [] })).reply).toContain('De nada');
    expect((await aiBi.reply({ message: 'Olá', history: [] })).reply).toContain('O que quer analisar');
  });
});

describe('BI — pedidos de detalhe e erros do ditado', () => {
  const aiBi = require('../../../src/modules/ai/ai.bi');
  const aiMetrics = require('../../../src/modules/ai/ai.metrics');
  const institutional = require('../../../src/modules/ai/ai.metrics.institutional');

  test('«notas para dançar» é o lançamento de notas', () => {
    expect(institutional.matchInstitucional('quais sao os professores com notas para dancar')).toBe('lancamento_notas');
    expect(institutional.matchInstitucional('faca um resumo dos professores')).toBe('lancamento_notas');
  });

  test('depois do painel, «quem é?» sobre notas em falta abre o lançamento de notas', () => {
    const painel = aiMetrics.METRICS.painel_direccao;
    const history = [{ role: 'assistant', content: 'Professores com notas em falta: 1' }];
    expect(aiBi.drillDownMetric('Preciso do seu nome', painel, history).id).toBe('lancamento_notas');
    expect(aiBi.drillDownMetric('Então faça o relatório', painel, history).id).toBe('lancamento_notas');
    expect(aiBi.drillDownMetric('Obrigado', painel, history)).toBeNull();
  });

  test('noutro indicador, pedir os nomes repete o próprio indicador', () => {
    const lanc = aiMetrics.METRICS.lancamento_notas;
    expect(aiBi.drillDownMetric('Preciso do nome', lanc, []).id).toBe('lancamento_notas');
  });
});

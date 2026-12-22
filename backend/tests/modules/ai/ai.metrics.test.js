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

const academicRow = (overrides = {}) => ({
  matricula_id: 1,
  aluno_id: 10,
  aluno: 'Aluno A',
  turma_id: 2,
  turma: '10.ª A',
  classe: 10,
  curso_id: 1,
  curso: 'Informática',
  disciplina_id: 3,
  disciplina: 'Matemática',
  nota_1pp: 14,
  nota_1pt: 14,
  nota_2pp: 14,
  nota_2pt: 14,
  nota_3pp: 14,
  nota_3pt: 14,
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
    expect(aiMetrics.matchMetric('Investiga a situação geral do colégio e apresenta recomendações')?.id).toBe('diagnostico_integrado');
    expect(aiMetrics.matchMetric('Quero o resumo executivo da escola')?.id).toBe('resumo_executivo');
    expect(aiMetrics.matchMetric('Como está o colegio?')?.id).toBe('resumo_executivo');
    expect(aiMetrics.matchMetric('Quantos estudantes temos?')?.id).toBe('total_alunos');
    expect(aiMetrics.matchMetric('Qual cadeira tem a média mais baixa?')?.id).toBe('media_por_disciplina');
    expect(aiMetrics.matchMetric('Qual a situacao das matriculas?')?.id).toBe('matriculas_por_estado');
    expect(aiMetrics.matchMetric('Compara o desempenho por turma')?.id).toBe('aproveitamento_global');
    expect(aiMetrics.matchMetric('Qual professor tem melhor aproveitamento?')?.id).toBe('desempenho_por_professor');
    expect(aiMetrics.matchMetric('Analisa o colégio: qual professor teve melhor aproveitamento?')?.id)
      .toBe('desempenho_por_professor');
    expect(aiMetrics.matchMetric('Qual turma tem pior aproveitamento?')?.id).toBe('aproveitamento_global');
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

  test('cruza indicadores institucionais e resultados por classe, disciplina e trimestre', async () => {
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
        ...Array.from({ length: 5 }, (_, i) => outcome({
          matricula_id: i + 1, aluno_id: i + 1, nota_parcial: 12, nota_trimestral: 12,
        })),
        outcome({ matricula_id: 6, aluno_id: 6, nota_parcial: 14, nota_trimestral: 5 }),
        outcome({ matricula_id: 7, aluno_id: 7, nota_parcial: 12, nota_trimestral: null }),
        outcome({ matricula_id: 8, aluno_id: 8, nota_parcial: 12, nota_trimestral: null }),
        ...Array.from({ length: 5 }, (_, i) => outcome({
          matricula_id: i + 20, aluno_id: i + 20, disciplina_id: 4, disciplina: 'Português',
          nota_parcial: 4, nota_trimestral: 4,
        })),
      ]]);

    const result = await aiMetrics.runMetric(
      'diagnostico_integrado',
      'Investiga a situação geral do colégio'
    );

    expect(result.cards.find((card) => card.label === 'Alunos registados').value).toBe(3003);
    expect(result.cards.find((card) => card.label === 'Resultados académicos completos').value).toBe(11);
    expect(result.cards.find((card) => card.label === 'Resultados académicos incompletos').value).toBe(2);
    expect(result.cards.find((card) => card.label === 'Grupos com amostra suficiente (n ≥ 5)').value).toBe(2);
    expect(result.insightData.comparableGroups).toBe(2);
    expect(result.insightData.worst.etiqueta).toContain('Português');
    expect(result.table.rows).toHaveLength(2);
    expect(result.chart.data).toHaveLength(2);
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

  test('até ao segundo trimestre compara as turmas usando apenas os dois primeiros trimestres', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      academicRow({ matricula_id: 1, aluno_id: 10, disciplina_id: 1, disciplina: 'Matemática' }),
      academicRow({ matricula_id: 1, aluno_id: 10, disciplina_id: 2, disciplina: 'Português' }),
      academicRow({ matricula_id: 2, aluno_id: 11, disciplina_id: 1, disciplina: 'Matemática' }),
      academicRow({
        matricula_id: 2, aluno_id: 11, disciplina_id: 2, disciplina: 'Português',
        nota_2pp: 4, nota_2pt: 4,
        nota_3pp: 0, nota_3pt: 0,
      }),
    ]]);

    const result = await aiMetrics.runMetric('aproveitamento_global', 'Compara as turmas até ao segundo trimestre');
    expect(result.cards.find((card) => card.label === 'Período analisado').value).toBe('Até ao 2.º trimestre');
    expect(result.cards.find((card) => card.label === 'Alunos com resultado positivo').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Alunos com resultado negativo').value).toBe(1);
    expect(result.table.rows).toHaveLength(1);
    expect(result.table.rows[0].alunos_avaliaveis).toBe(2);
    expect(result.table.rows[0].taxa_aprovacao).toBe(50);
  });

  test('trimestre isolado usa apenas as duas avaliações desse trimestre e exclui incompletos', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      academicRow({
        matricula_id: 1, aluno_id: 10, disciplina_id: 1, disciplina: 'Matemática',
        nota_2pp: 0, nota_2pt: 0,
      }),
      academicRow({
        matricula_id: 2, aluno_id: 11, disciplina_id: 1, disciplina: 'Matemática',
        nota_1pt: null,
      }),
    ]]);

    const result = await aiMetrics.runMetric('aproveitamento_global', 'Qual a taxa de aprovação no primeiro trimestre?');
    expect(result.cards.find((card) => card.label === 'Período analisado').value).toBe('1.º trimestre');
    expect(result.cards.find((card) => card.label === 'Alunos com resultado positivo').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Alunos com resultado negativo').value).toBe(0);
    expect(result.cards.find((card) => card.label === 'Alunos com avaliações em falta').value).toBe(1);
    expect(result.table.rows[0].alunos_avaliaveis).toBe(1);
    expect(result.table.rows[0].taxa_aprovacao).toBe(100);
  });

  test('terceiro trimestre isolado ignora as notas dos dois primeiros', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      academicRow({
        nota_1pp: 0, nota_1pt: 0,
        nota_2pp: 0, nota_2pt: 0,
        nota_3pp: 12, nota_3pt: 12,
      }),
    ]]);

    const result = await aiMetrics.runMetric('aproveitamento_global', 'Qual a taxa de aprovação do 3.º trimestre?');
    expect(result.cards.find((card) => card.label === 'Período analisado').value).toBe('3.º trimestre');
    expect(result.cards.find((card) => card.label === 'Alunos com resultado positivo').value).toBe(1);
    expect(result.table.rows[0].taxa_aprovacao).toBe(100);
  });

  test('ranking do melhor aluno filtra a classe e o trimestre e separa cursos', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      // Curso Informática: dois alunos empatados com média 17.
      academicRow({ matricula_id: 1, aluno_id: 10, aluno: 'Ana', turma: '10Ainf', curso_id: 1, curso: 'Informática', disciplina_id: 1, nota_1pp: 18, nota_1pt: 18 }),
      academicRow({ matricula_id: 1, aluno_id: 10, aluno: 'Ana', turma: '10Ainf', curso_id: 1, curso: 'Informática', disciplina_id: 2, nota_1pp: 16, nota_1pt: 16 }),
      academicRow({ matricula_id: 2, aluno_id: 11, aluno: 'Bruno', turma: '10Ainf', curso_id: 1, curso: 'Informática', disciplina_id: 1, nota_1pp: 16, nota_1pt: 16 }),
      academicRow({ matricula_id: 2, aluno_id: 11, aluno: 'Bruno', turma: '10Ainf', curso_id: 1, curso: 'Informática', disciplina_id: 2, nota_1pp: 18, nota_1pt: 18 }),
      // Aluno com nota em falta numa disciplina: não entra no ranking.
      academicRow({ matricula_id: 3, aluno_id: 12, aluno: 'Carla', turma: '10Ainf', curso_id: 1, curso: 'Informática', disciplina_id: 1, nota_1pp: 20, nota_1pt: 20 }),
      academicRow({ matricula_id: 3, aluno_id: 12, aluno: 'Carla', turma: '10Ainf', curso_id: 1, curso: 'Informática', disciplina_id: 2, nota_1pt: null }),
      // Curso Ciências: classificação independente.
      academicRow({ matricula_id: 4, aluno_id: 13, aluno: 'Dário', turma: '10Acfb', curso_id: 2, curso: 'Ciências', disciplina_id: 3, nota_1pp: 19, nota_1pt: 19 }),
      academicRow({ matricula_id: 4, aluno_id: 13, aluno: 'Dário', turma: '10Acfb', curso_id: 2, curso: 'Ciências', disciplina_id: 4, nota_1pp: 19, nota_1pt: 19 }),
      // Outra classe nunca deve aparecer.
      academicRow({ matricula_id: 5, aluno_id: 14, aluno: 'Elisa', classe: 11, turma: '11A', curso_id: 2, curso: 'Ciências', disciplina_id: 5 }),
    ]]);

    expect(aiMetrics.matchMetric('Qual o melhor aluno da 10.ª classe no 1.º trimestre?')?.id)
      .toBe('melhor_aluno_classe');

    const result = await aiMetrics.runMetric(
      'melhor_aluno_classe',
      'Qual o melhor aluno da 10.ª classe no 1.º trimestre?'
    );

    expect(result.cards.find((card) => card.label === 'Classe analisada').value).toBe('10.ª classe');
    expect(result.cards.find((card) => card.label === 'Trimestre analisado').value).toBe('1.º trimestre');
    expect(result.cards.find((card) => card.label === 'Cursos com resultados').value).toBe(2);
    expect(result.cards.find((card) => card.label === 'Alunos avaliáveis').value).toBe(3);
    expect(result.cards.find((card) => card.label === 'Alunos com avaliações em falta').value).toBe(1);
    expect(result.individualData).toBe(true);
    expect(result.table.rows).toHaveLength(3);
    expect(result.table.rows.every((row) => row.posicao === 1)).toBe(true);
    expect(result.table.rows.some((row) => row.aluno === 'Dário' && row.media_trimestral === 19)).toBe(true);
    expect(result.table.rows.some((row) => row.aluno === 'Ana' && row.media_trimestral === 17)).toBe(true);
    expect(result.table.rows.some((row) => row.aluno === 'Bruno' && row.media_trimestral === 17)).toBe(true);
    expect(result.table.rows.some((row) => row.aluno === 'Carla' || row.aluno === 'Elisa')).toBe(false);
  });

  test('turmas sem curso mas com disciplinas atribuídas (primário, I ciclo) contam nas taxas', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    const query = jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      academicRow({ matricula_id: 5, aluno_id: 20, aluno: 'Aluno 7.ª', curso_id: null, tem_atribuicoes: 1, disciplina_id: 1, disciplina: 'Matemática' }),
      academicRow({ matricula_id: 6, aluno_id: 21, aluno: 'Sem atribuições', curso_id: null, tem_atribuicoes: 0, disciplina_id: 1 }),
    ]]);

    const result = await aiMetrics.runMetric('aproveitamento_global', 'Quais são os resultados anuais?');
    expect(query.mock.calls[0][0].sql).toContain('turma_professores');
    expect(result.cards.find((card) => card.label === 'Alunos com resultado positivo').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Alunos em turmas sem currículo confirmado').value).toBe(1);
  });

  test('anual apresenta alunos positivos e negativos e exclui quem tem avaliações em falta', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      academicRow({ matricula_id: 1, aluno_id: 10, aluno: 'Aluno Positivo', disciplina_id: 1, disciplina: 'Matemática' }),
      academicRow({ matricula_id: 1, aluno_id: 10, aluno: 'Aluno Positivo', disciplina_id: 2, disciplina: 'Português' }),
      academicRow({ matricula_id: 2, aluno_id: 11, aluno: 'Aluno Negativo', disciplina_id: 1, disciplina: 'Matemática' }),
      academicRow({
        matricula_id: 2, aluno_id: 11, aluno: 'Aluno Negativo',
        disciplina_id: 2, disciplina: 'Português',
        nota_3pp: 0, nota_3pt: 0,
      }),
      academicRow({
        matricula_id: 3, aluno_id: 12, aluno: 'Aluno Incompleto',
        disciplina_id: 1, disciplina: 'Matemática',
        nota_3pt: null,
      }),
      academicRow({
        matricula_id: 4, aluno_id: 13, aluno: 'Aluno Sem Currículo',
        curso_id: null,
        disciplina_id: 1,
      }),
    ]]);

    const result = await aiMetrics.runMetric('aproveitamento_global', 'Quais são os resultados anuais?');
    expect(result.cards.find((card) => card.label === 'Período analisado').value).toBe('Ano lectivo');
    expect(result.cards.find((card) => card.label === 'Alunos com resultado positivo').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Alunos com resultado negativo').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Alunos com avaliações em falta').value).toBe(1);
    expect(result.cards.find((card) => card.label === 'Alunos em turmas sem currículo confirmado').value).toBe(1);
    expect(result.individualData).toBe(true);
    expect(result.table.rows).toHaveLength(2);
    expect(result.table.rows.map((row) => row.situacao).sort()).toEqual(['Negativo', 'Positivo']);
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

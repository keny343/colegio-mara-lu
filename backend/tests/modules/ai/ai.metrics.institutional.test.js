const inst = require('../../../src/modules/ai/ai.metrics.institutional');
const aiMetrics = require('../../../src/modules/ai/ai.metrics');
const aiInsights = require('../../../src/modules/ai/ai.insights');
const analyticsDb = require('../../../src/config/analyticsDatabase');

const row = (disciplina, professor, periodo, lancadas, extra = {}) => ({
  turma_id: 1, turma: '9.ª A', classe: 9, alunos: 10,
  disciplina_id: disciplina === 'Matemática' ? 1 : 2, disciplina,
  professor_id: professor === 'Esperança' ? 20 : 21, professor, periodo, lancadas, ...extra,
});

describe('Indicadores institucionais', () => {
  afterEach(() => jest.restoreAllMocks());

  test('o período ainda em curso não conta como falta; o atraso de uma disciplina conta', () => {
    const linhas = inst.calcularLancamentos([
      ...['1PP', '1PT', '2PP', '2PT', '3PP'].map((p) => row('Matemática', 'Esperança', p, 10)),
      ...['1PP', '1PT', '2PP'].map((p) => row('Física', 'Adelino', p, 10)),
      row('Física', 'Adelino', '2PT', 7),
    ]);
    const mat = linhas.find((l) => l.disciplina === 'Matemática');
    const fis = linhas.find((l) => l.disciplina === 'Física');
    expect(mat).toEqual(expect.objectContaining({ esperadas: 50, lancadas: 50, em_falta: 0, situacao: 'Em dia' }));
    expect(fis).toEqual(expect.objectContaining({ esperadas: 50, lancadas: 37, em_falta: 13, periodos_em_falta: '2PT, 3PP' }));
    expect(linhas[0].disciplina).toBe('Física');
    const r = inst.resumoLancamentos(linhas);
    expect(r.percentagem).toBe(87);
    expect(r.professoresComFalta).toBe(1);
  });

  test('turma sem nenhuma nota não conta como atraso', () => {
    const [l] = inst.calcularLancamentos([row('Matemática', 'Esperança', null, 0)]);
    expect(l).toEqual(expect.objectContaining({ esperadas: 0, em_falta: 0, situacao: 'Sem lançamentos na turma' }));
  });

  test('assiduidade: faltas por aluno, justificadas e alunos com 5 ou mais faltas', () => {
    const [t] = inst.calcularAssiduidade(
      [{ turma_id: 1, turma: '7.ª A', alunos: 4, faltas: 10, justificadas: 4 }],
      [{ turma_id: 1, faltas: 6 }, { turma_id: 1, faltas: 4 }, { turma_id: 1, faltas: 0 }, { turma_id: 1, faltas: 0 }]
    );
    expect(t).toEqual({ turma_id: 1, turma: '7.ª A', alunos: 4, faltas: 10, faltas_por_aluno: 2.5, justificadas_pct: 40, alunos_muitas_faltas: 1 });
  });

  test.each([
    ['Mostra o painel da direcção', 'painel_direccao'],
    ['Que professores têm notas por lançar?', 'lancamento_notas'],
    ['Há provas em falta?', 'lancamento_notas'],
    ['Como está a assiduidade por turma?', 'assiduidade_por_turma'],
    ['Evolução das inscrições por mês', 'evolucao_inscricoes'],
    ['Distribuição de faltas', 'faltas_distribuicao'],
    ['Qual é o resumo executivo?', 'resumo_executivo'],
  ])('«%s» → %s', (question, id) => {
    expect(aiMetrics.matchMetric(question).id).toBe(id);
  });

  test('lancamento_notas devolve cartões, tabela e leituras', async () => {
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      ...['1PP', '1PT'].map((p) => row('Matemática', 'Esperança', p, 10)),
      row('Física', 'Adelino', '1PP', 10),
    ]]);
    const payload = await aiMetrics.runMetric('lancamento_notas');
    expect(payload.cards.find((c) => c.label === 'Notas em falta').value).toBe(10);
    const titles = aiInsights.buildInsights(payload).map((i) => i.title);
    expect(titles).toEqual(expect.arrayContaining(['Notas em falta', 'Pedir os lançamentos em falta', 'Período em curso']));
  });
});

describe('Âmbito dos indicadores trimestrais', () => {
  const o = (trimestre, classe) => ({ trimestre, classe, completo: true, situacao: 'aprovado' });
  const todos = [o(1, 7), o(2, 7), o(2, 10), o(3, 10)];

  test('filtra por trimestre e por classe e diz o âmbito aplicado', () => {
    expect(aiMetrics.scopeOutcomes(todos, 'taxa no 2.º trimestre', 'base').filtrados).toHaveLength(2);
    const r = aiMetrics.scopeOutcomes(todos, 'segundo trimestre da 10.ª classe', 'base');
    expect(r.filtrados).toEqual([o(2, 10)]);
    expect(r.periodo).toBe('2.º trimestre, 10.ª classe · base');
    expect(aiMetrics.scopeOutcomes(todos, 'taxa de aprovação', 'base')).toEqual({ filtrados: todos, periodo: 'base' });
  });

  test('«1 trimestre» depois de um indicador recalcula esse indicador só para o 1.º trimestre', async () => {
    const aiBi = require('../../../src/modules/ai/ai.bi');
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true);
    const run = jest.spyOn(aiMetrics, 'runMetric').mockResolvedValue({
      metric: { id: 'taxa_notas_positivas', name: 'Taxa', description: 'd', formula: 'f', source: 's', period: '1.º trimestre' },
      generatedAt: 'x', cards: [],
    });
    const result = await aiBi.reply({ message: '1 trimestre', history: [], context: { state: { metric: 'taxa_notas_positivas' } } });
    expect(result.metric.id).toBe('taxa_notas_positivas');
    expect(run).toHaveBeenCalledWith('taxa_notas_positivas', expect.stringMatching(/1 trimestre/));
  });
});

const aiMetrics = require('../../../src/modules/ai/ai.metrics');
const analyticsDb = require('../../../src/config/analyticsDatabase');

// Formato actual da consulta: currículo + atribuição real do professor.
const row = (o = {}) => ({
  matricula_id: 1, aluno_id: 10, turma_id: 2, turma: '10.ª A', classe: 10,
  disciplina_id: 3, disciplina: 'Matemática', trimestre: 1,
  nota_parcial: 12, nota_trimestral: 12,
  professor_atribuido_id: 7, professor_atribuido_nome: 'Professora A',
  lancamentos_registados: 2, ...o,
});

describe('BI — Fase 2 (consolidação)', () => {
  beforeEach(() => jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(true));
  afterEach(() => jest.restoreAllMocks());

  test('a consulta parte das matrículas activas, do currículo e dos trimestres já iniciados', async () => {
    const q = jest.spyOn(analyticsDb, 'query').mockResolvedValue([[row()]]);
    await aiMetrics.runMetric('taxa_notas_positivas', 'taxa de aprovação');
    const { sql } = q.mock.calls[0][0];
    expect(sql).toMatch(/FROM matriculas m/);
    expect(sql).toMatch(/m\.status = 'ativa'/);
    expect(sql).toMatch(/t\.ativo = 1/);
    expect(sql).toMatch(/HAVING COUNT\(DISTINCT tp\.professor_id\) = 1/);
    expect(sql).toMatch(/tri\.trimestre <= prog\.progresso/);
  });

  test('disciplina do currículo sem notas conta como incompleta; nota fora da escala é ignorada', async () => {
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      row(),
      row({ matricula_id: 2, nota_parcial: null, nota_trimestral: null, lancamentos_registados: 0 }),
      row({ matricula_id: 3, nota_parcial: 25, nota_trimestral: 12 }), // 25 > 20: fora da escala
    ]]);
    const r = await aiMetrics.runMetric('taxa_notas_positivas', 'taxa de aprovação');
    const card = (l) => r.cards.find((c) => c.label === l).value;
    expect(card('Resultados completos')).toBe(1);
    expect(card('Resultados incompletos')).toBe(2);
  });

  test('o professor é o da atribuição real; sem atribuição única não é atribuído', async () => {
    jest.spyOn(analyticsDb, 'query').mockResolvedValue([[
      row(),
      row({ matricula_id: 2 }),
      row({ matricula_id: 3, professor_atribuido_id: null, professor_atribuido_nome: null }),
    ]]);
    const r = await aiMetrics.runMetric('desempenho_por_professor', 'desempenho por professor');
    const card = (l) => r.cards.find((c) => c.label === l).value;
    expect(card('Professores analisados')).toBe(1);
    expect(card('Resultados atribuíveis')).toBe(2);
    expect(card('Resultados não atribuíveis')).toBe(1);
  });
});

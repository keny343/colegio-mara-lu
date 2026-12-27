const analytics = require('../../../src/modules/ai/ai.analytics');
const advanced = require('../../../src/modules/ai/ai.metrics.advanced');
const aiMetrics = require('../../../src/modules/ai/ai.metrics');

// Aluno da matriz académica com as notas (parcial, trimestral) por disciplina e trimestre.
function aluno(id, { turma = 1, classe = 10, notas = {} } = {}) {
  return {
    matricula_id: id,
    aluno: `Aluno ${id}`,
    turma_id: turma,
    turma: `T${turma}`,
    classe,
    curso_id: null,
    disciplinas: Object.entries(notas).map(([disciplina, tri], i) => ({
      disciplina_id: i + 1,
      disciplina,
      notas: {
        1: { parcial: tri[0] ?? null, trimestral: tri[0] ?? null },
        2: { parcial: tri[1] ?? null, trimestral: tri[1] ?? null },
        3: { parcial: tri[2] ?? null, trimestral: tri[2] ?? null },
      },
    })),
  };
}

describe('Estatística descritiva', () => {
  test('média, mediana, desvio padrão amostral e quartis', () => {
    const r = analytics.resumoEstatistico([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(r.n).toBe(8);
    expect(r.media).toBe(5);
    expect(r.mediana).toBe(4.5);
    expect(r.desvio_padrao).toBe(2.1); // amostral: sqrt(32/7)
    expect(r.q1).toBe(4);
    expect(r.q3).toBe(5.5);
    expect(r.minimo).toBe(2);
    expect(r.maximo).toBe(9);
  });

  test('ignora valores em falta e trata listas vazias', () => {
    expect(analytics.resumoEstatistico([null, undefined]).n).toBe(0);
    expect(analytics.resumoEstatistico([10, null, 20]).media).toBe(15);
  });

  test('distribuição em faixas da escala e uma média que esconde extremos', () => {
    const d = analytics.distribuicao([10, 40, 55, 75, 90, 95]);
    expect(d.map((x) => x.alunos)).toEqual([1, 1, 1, 1, 2]);
    const turma = [aluno(1, { notas: { Mat: [20, 20] } }), aluno(2, { notas: { Mat: [2, 2] } }),
      aluno(3, { notas: { Mat: [19, 19] } }), aluno(4, { notas: { Mat: [3, 3] } }), aluno(5, { notas: { Mat: [11, 11] } })];
    const e = analytics.estatisticaDescritiva(turma);
    expect(e.geral.media).toBe(55);
    expect(e.por_turma[0].heterogenea).toBe(true);
  });
});

describe('Diagnóstico', () => {
  test('correlação de Pearson e a sua força', () => {
    expect(analytics.pearson([1, 2, 3, 4], [2, 4, 6, 8]).r).toBe(1);
    expect(analytics.pearson([1, 2, 3, 4], [8, 6, 4, 2]).forca).toBe('forte negativa');
    expect(analytics.pearson([1, 1, 1], [1, 2, 3]).forca).toBe('sem variação');
    expect(analytics.pearson([1, 2], [1, 2]).forca).toBe('dados insuficientes');
  });

  test('mais faltas injustificadas, média mais baixa', () => {
    const students = [aluno(1, { notas: { Mat: [16, 16] } }), aluno(2, { notas: { Mat: [12, 12] } }),
      aluno(3, { notas: { Mat: [8, 8] } }), aluno(4, { notas: { Mat: [6, 6] } })];
    const faltas = [{ matricula_id: 2, injustificadas: 2 }, { matricula_id: 3, injustificadas: 5 }, { matricula_id: 4, injustificadas: 7 }];
    const d = analytics.diagnostico(students, faltas);
    expect(d.faltas_vs_media.r).toBeLessThan(-0.9);
    expect(d.disciplinas[0]).toMatchObject({ disciplina: 'Mat', negativas: 2, quota_pct: 100 });
  });

  test('turma muito abaixo das outras da mesma classe', () => {
    const fortes = Array.from({ length: 12 }, (_, i) => aluno(i + 1, { turma: 1, notas: { Mat: [15 + (i % 3), 15] } }));
    const fracas = Array.from({ length: 12 }, (_, i) => aluno(i + 20, { turma: 2, notas: { Mat: [8 + (i % 3), 8] } }));
    const d = analytics.diagnostico([...fortes, ...fracas]);
    const t2 = d.turmas.find((t) => t.turma === 'T2');
    expect(t2.leitura).toBe('abaixo das outras turmas');
    expect(t2.diferenca_pp).toBeLessThan(-25);
  });
});

describe('Simulação de cenários', () => {
  const students = [
    aluno(1, { classe: 10, notas: { Mat: [8, 8], Port: [14, 14] } }),          // 1 negativa
    aluno(2, { classe: 10, notas: { Mat: [6, 6], Port: [7, 7], Fis: [5, 5], Qui: [4, 4] } }), // 4 negativas
    aluno(3, { classe: 10, notas: { Mat: [15, 15], Port: [16, 16] } }),        // sem negativas
  ];

  test('alunos com uma negativa recuperam: transitam mais', () => {
    const s = analytics.simularCenario(students, { tipo: 'recuperar_negativas', max_negativas: 1 });
    expect(s.alunos_afectados).toBe(1);
    expect(s.antes.sem_negativas).toBe(1);
    expect(s.depois.sem_negativas).toBe(2);
    expect(s.variacao.transitariam_pp).toBeCloseTo(33.3, 0);
    // 4 negativas na 10.ª classe: sem direito a recurso (regra do sistema), antes e depois.
    expect(s.depois.sem_direito_recurso).toBe(1);
  });

  test('subir uma disciplina não ultrapassa o máximo da escala', () => {
    const s = analytics.simularCenario(students, { tipo: 'subir_disciplina', disciplina: 'Mat', valores: 10 });
    expect(s.alunos_afectados).toBe(3);
    expect(s.depois.media_geral_pct).toBeGreaterThan(s.antes.media_geral_pct);
  });

  test('cenário desconhecido ou incompleto devolve erro 400', () => {
    expect(() => analytics.simularCenario(students, { tipo: 'magia' })).toThrow(/Cenário desconhecido/);
    try { analytics.simularCenario(students, { tipo: 'subir_disciplina' }); } catch (e) { expect(e.status).toBe(400); }
  });

  test('o assistente percebe cenários em linguagem natural', () => {
    expect(advanced.cenarioDaPergunta('E se os alunos com até 2 negativas recuperassem?')).toEqual({ tipo: 'recuperar_negativas', max_negativas: 2 });
    expect(advanced.cenarioDaPergunta('e se a média de Matemática subir 2 valores', ['Matemática'])).toMatchObject({ tipo: 'subir_disciplina', disciplina: 'Matemática', valores: 2 });
    expect(aiMetrics.matchMetric('E se os alunos com uma negativa recuperarem?')?.id).toBe('simulacao_cenario');
    expect(aiMetrics.matchMetric('Qual é o desvio padrão das notas?')?.id).toBe('estatistica_descritiva');
    expect(aiMetrics.matchMetric('Qual a probabilidade de negativa no próximo trimestre?')?.id).toBe('previsao_risco');
    expect(aiMetrics.matchMetric('Mostra o esquema em estrela')?.id).toBe('modelo_analitico');
  });
});

describe('Impacto das decisões', () => {
  test('abrangidos melhoraram mais do que os restantes', () => {
    const foto = [
      { matricula_id: 1, grupo: 'tratado', media_pct: 40, negativas: 2 },
      { matricula_id: 2, grupo: 'tratado', media_pct: 45, negativas: 1 },
      { matricula_id: 3, grupo: 'referencia', media_pct: 70, negativas: 0 },
      { matricula_id: 4, grupo: 'referencia', media_pct: 60, negativas: 0 },
    ];
    const agora = new Map([[1, { media_pct: 50, negativas: 1 }], [2, { media_pct: 55, negativas: 0 }], [3, { media_pct: 71, negativas: 0 }], [4, { media_pct: 61, negativas: 0 }]]);
    const r = analytics.impactoDecisao(foto, agora);
    expect(r.tratados).toMatchObject({ alunos: 2, variacao_pp: 10, recuperaram: 1, com_negativas_antes: 2, com_negativas_agora: 1 });
    expect(r.referencia.variacao_pp).toBe(1);
    expect(r.efeito_estimado_pp).toBe(9);
    expect(r.leitura).toBe('os alunos abrangidos melhoraram mais do que os restantes');
  });

  test('fotografia separa abrangidos (com negativas nas turmas do alerta) dos restantes', () => {
    const students = [aluno(1, { turma: 1, notas: { Mat: [8, 8] } }), aluno(2, { turma: 1, notas: { Mat: [15, 15] } }), aluno(3, { turma: 2, notas: { Mat: [7, 7] } })];
    const f = analytics.fotografar(students, [1]);
    expect(f.find((x) => x.matricula_id === 1).grupo).toBe('tratado');
    expect(f.find((x) => x.matricula_id === 2).grupo).toBe('referencia');
    expect(f.find((x) => x.matricula_id === 3).grupo).toBe('referencia');
  });
});

describe('Modelo preditivo experimental', () => {
  test('regressão logística separa um padrão simples', () => {
    const X = []; const y = [];
    for (let i = 0; i < 40; i += 1) { X.push([i]); y.push(i >= 20 ? 1 : 0); }
    const m = analytics.treinarLogistica(X, y, { iteracoes: 3000, taxa: 0.5 });
    expect(m.prever([35])).toBeGreaterThan(0.8);
    expect(m.prever([5])).toBeLessThan(0.2);
    expect(analytics.auc([0.9, 0.8, 0.2, 0.1], [1, 1, 0, 0])).toBe(1);
  });

  test('métricas de classificação a partir da matriz de confusão', () => {
    const r = analytics.metricasClassificacao([1, 1, 0, 0], [1, 0, 1, 0]);
    expect(r).toMatchObject({ exactidao: 0.5, precisao: 0.5, sensibilidade: 0.5, f1: 0.5 });
  });

  test('treina com o trimestre anterior, avalia por validação cruzada e prevê o seguinte', () => {
    const students = [];
    for (let i = 0; i < 40; i += 1) {
      const fraco = i % 2 === 0;
      const t1 = fraco ? 7 + (i % 3) : 13 + (i % 4);
      const t2 = fraco ? (i % 6 === 0 ? 11 : 8) : 14;
      students.push(aluno(i + 1, { notas: { Mat: [t1, t2], Port: [t1 + 1, t2 + 1] } }));
    }
    const m = analytics.modeloPreditivo(students);
    expect(m.disponivel).toBe(true);
    expect(m.alvo).toMatch(/2\.º trimestre/);
    expect(m.validacao.auc).toBeGreaterThan(0.8);
    expect(m.previsao_proximo_trimestre.trimestre).toBe(3);
    expect(m.limitacoes.length).toBeGreaterThan(0);
  });

  test('com um só trimestre fechado não treina', () => {
    const m = analytics.modeloPreditivo([aluno(1, { notas: { Mat: [10] } })]);
    expect(m.disponivel).toBe(false);
  });
});

describe('faltas por trimestre (calendário escolar)', () => {
  const calendario = [
    { trimestre: 1, data_inicio: '2026-02-02', data_fim: '2026-04-30' },
    { trimestre: 2, data_inicio: '2026-05-11', data_fim: '2026-08-14' },
    { trimestre: 3, data_inicio: '2026-09-01', data_fim: '2026-12-04' },
  ];
  test('atribui cada falta injustificada ao seu trimestre e ignora férias e justificadas', () => {
    const m = analytics.faltasPorTrimestre([
      { matricula_id: 1, data_falta: '2026-03-10', injustificada: 1 },
      { matricula_id: 1, data_falta: '2026-04-30', injustificada: 1 },
      { matricula_id: 1, data_falta: '2026-05-05', injustificada: 1 },
      { matricula_id: 1, data_falta: '2026-06-01', injustificada: 0 },
      { matricula_id: 2, data_falta: '2026-09-15', injustificada: 1 },
    ], calendario);
    expect(m.get(1)).toEqual({ 1: 2, 2: 0, 3: 0 });
    expect(m.get(2)).toEqual({ 1: 0, 2: 0, 3: 1 });
  });
  test('sem calendário completo devolve null', () => {
    expect(analytics.faltasPorTrimestre([], calendario.slice(0, 2))).toBeNull();
    expect(analytics.faltasPorTrimestre([], undefined)).toBeNull();
  });
});

describe('Modelo preditivo com faltas', () => {
  test('com faltas por trimestre acrescenta a variável e muda a limitação', () => {
    const students = [];
    const faltas = new Map();
    for (let i = 0; i < 40; i += 1) {
      const fraco = i % 2 === 0;
      const t1 = fraco ? 7 + (i % 3) : 13 + (i % 4);
      const t2 = fraco ? 8 : 14;
      students.push(aluno(i + 1, { notas: { Mat: [t1, t2], Port: [t1 + 1, t2 + 1] } }));
      faltas.set(i + 1, { 1: fraco ? 4 : 0, 2: 0, 3: 0 });
    }
    const sem = analytics.modeloPreditivo(students);
    const com = analytics.modeloPreditivo(students, { faltasPorTrimestre: faltas });
    expect(sem.coeficientes).toHaveLength(4);
    expect(com.coeficientes).toHaveLength(5);
    expect(com.coeficientes[4].variavel).toMatch(/Faltas injustificadas/);
    expect(com.usa_faltas).toBe(true);
    expect(com.limitacoes.join(' ')).toMatch(/calendário escolar/);
    expect(sem.limitacoes.join(' ')).toMatch(/não está definido/);
  });
});

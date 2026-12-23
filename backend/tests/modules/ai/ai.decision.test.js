const decision = require('../../../src/modules/ai/ai.decision');
const { matchInstitucional } = require('../../../src/modules/ai/ai.metrics.institutional');

const disc = (id, nome, [p1, t1, p2, t2, p3, t3]) => ({
  disciplina_id: id,
  disciplina: nome,
  notas: { 1: { parcial: p1, trimestral: t1 }, 2: { parcial: p2, trimestral: t2 }, 3: { parcial: p3, trimestral: t3 } },
});
const aluno = (id, classe, disciplinas, turma = '9.ª A') => ({ matricula_id: id, aluno: `Aluno ${id}`, turma, turma_id: 1, classe, disciplinas });

describe('Apoio à decisão — metas e semáforos', () => {
  test('máximo e mínimo com margem', () => {
    const max = { tipo: 'max', valor: 25, margem: 10 };
    expect(decision.semaforo(20, max)).toBe('verde');
    expect(decision.semaforo(33.9, max)).toBe('amarelo');
    expect(decision.semaforo(40, max)).toBe('vermelho');
    const min = { tipo: 'min', valor: 95, margem: 5 };
    expect(decision.semaforo(99.9, min)).toBe('verde');
    expect(decision.semaforo(92, min)).toBe('amarelo');
    expect(decision.semaforo(80, min)).toBe('vermelho');
    expect(decision.semaforo(null, min)).toBeNull();
  });

  test('validação das metas', () => {
    expect(decision.validarMetas({ negativas_pct: { valor: 30, margem: 5 } })).toEqual({ negativas_pct: { valor: 30, margem: 5 } });
    expect(() => decision.validarMetas({ xpto: { valor: 1 } })).toThrow('Meta desconhecida');
    expect(() => decision.validarMetas({ negativas_pct: { valor: -1 } })).toThrow('Valor inválido');
    expect(() => decision.validarMetas({})).toThrow('pelo menos uma meta');
  });
});

describe('Apoio à decisão — evolução por trimestre', () => {
  test('compara só alunos com os dois trimestres fechados', () => {
    const students = [
      aluno(1, 9, [disc(1, 'Mat', [8, 8, 12, 12, null, null])]), // negativa no 1.º, positiva no 2.º
      aluno(2, 9, [disc(1, 'Mat', [12, 12, 12, 12, 14, 14])]),
      aluno(3, 9, [disc(1, 'Mat', [9, 9, 9, 9, null, null])]),
    ];
    const ev = decision.calcularEvolucao(students);
    expect(ev.global[0].com_negativas_pct).toBe(66.7);
    expect(ev.global[1].com_negativas_pct).toBe(33.3);
    // 3.º trimestre só com 1 aluno: compara 2.º→3.º com esse aluno (0 → 0)
    expect(ev.variacaoGlobal).toEqual({ de: 2, para: 3, valor: 0, alunos: 1 });
  });

  test('trimestre a meio (só a parcial) não conta como fechado', () => {
    const s = aluno(1, 9, [disc(1, 'Mat', [8, 8, 15, null, null, null])]);
    expect(decision.alunoNoTrimestre(s, 2)).toBeNull();
    expect(decision.alunoNoTrimestre(s, 1).negativas).toBe(1);
  });
});

describe('Apoio à decisão — índice de risco', () => {
  test('junta negativas, perto do mínimo, descida e faltas, com motivos', () => {
    const s = aluno(7, 9, [
      disc(1, 'Matemática', [8, 8, 4, 4, null, null]),
      disc(2, 'Física', [9, 9, 8, 8, null, null]),
      disc(3, 'Inglês', [11, 11, 10, 10, null, null]),
    ]);
    const faltas = new Map([[3, 4]]);
    const aulas = new Map([[3, 2]]); // 2 aulas/semana → limite 4
    const r = decision.calcularRiscoAluno(s, faltas, aulas);
    // 2 negativas (30) + 1 perto (5) + descida de 10 pp (20) + faltas no limite (20)
    expect(r.indice).toBe(75);
    expect(r.nivel).toBe('alto');
    expect(r.motivos).toMatch(/2 negativa\(s\): Matemática, Física/);
    expect(r.motivos).toMatch(/faltas no limite: Inglês \(4\/4\)/);
  });

  test('aluno sem sinais fica com risco baixo', () => {
    const r = decision.calcularRiscoAluno(aluno(8, 5, [disc(1, 'LP', [8, 8, 8, 8, null, null])]));
    expect(r.indice).toBe(0);
    expect(r.nivel).toBe('baixo');
    expect(r.motivos).toBe('sem sinais de risco');
  });

  test('calcularRiscos ordena do maior para o menor', () => {
    const lista = decision.calcularRiscos([
      aluno(1, 9, [disc(1, 'Mat', [12, 12, null, null, null, null])]),
      aluno(2, 9, [disc(1, 'Mat', [5, 5, null, null, null, null])]),
    ], [], []);
    expect(lista.map((r) => r.matricula_id)).toEqual([2, 1]);
  });
});

describe('Apoio à decisão — seguimento e perguntas', () => {
  test('estado de cada decisão', () => {
    expect(decision.estadoDecisao(3, 0)).toBe('resolvido');
    expect(decision.estadoDecisao(5, 3)).toBe('a melhorar');
    expect(decision.estadoDecisao(3, 3)).toBe('sem alteração');
    expect(decision.estadoDecisao(3, 4)).toBe('piorou');
    expect(decision.estadoDecisao(3, null)).toBe('sem dados');
  });

  test('perguntas do BI para os novos indicadores', () => {
    expect(matchInstitucional('quem precisa de apoio primeiro')).toBe('indice_risco');
    expect(matchInstitucional('qual e o indice de risco dos alunos')).toBe('indice_risco');
    expect(matchInstitucional('como evoluiu a situacao entre trimestres')).toBe('evolucao_trimestral');
    expect(matchInstitucional('as turmas melhoraram')).toBe('evolucao_trimestral');
    expect(matchInstitucional('compara os anos lectivos')).toBe('comparacao_anos');
    expect(matchInstitucional('evolucao das inscricoes por mes')).toBe('evolucao_inscricoes');
  });

  test('filtros do painel', () => {
    expect(decision.lerFiltros({ trimestre: '2', classe: '9', curso_id: 'x' })).toEqual({ trimestre: 2, classe: 9, curso_id: null });
    expect(decision.lerFiltros({ trimestre: '5' }).trimestre).toBeNull();
    const alunos = [{ classe: 9, curso_id: null }, { classe: 10, curso_id: 1 }];
    expect(decision.filtrarAlunos(alunos, { classe: 10, curso_id: null })).toHaveLength(1);
    expect(decision.descreverFiltros({ trimestre: 2, classe: 10, curso_id: 1 }, [{ id: 1, nome: 'Informática' }]))
      .toBe('2.º trimestre · 10.ª classe · curso de Informática');
  });
});

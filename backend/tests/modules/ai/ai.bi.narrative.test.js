const narrative = require('../../../src/modules/ai/ai.bi.narrative');

const base = (id, extra = {}) => ({
  metric: { id, name: 'Nome', formula: 'f', period: 'situação actual', description: 'd', source: 's' },
  cards: [], insights: [], table: { columns: [], rows: [] }, ...extra,
});

describe('BI — respostas em linguagem natural', () => {
  test('contagens: frase natural, sem SQL no critério', () => {
    const r = narrative.narrar({ ...base('total_professores'), metric: { id: 'total_professores', name: 'Total de professores', formula: "COUNT(*) FROM usuarios WHERE role = 'professor'", period: 'situação actual' }, cards: [{ label: 'Professores', value: 9 }] });
    expect(r.reply.split('\n')[0]).toBe('Neste momento há **9** professores.');
    expect(r.reply).not.toMatch(/COUNT|FROM/);
    expect(r.speech).toBe('Neste momento há 9 professores.');
    expect(r.suggestion).toBe('resumo dos professores');
  });

  test('notas em falta nomeiam o professor', () => {
    const r = narrative.narrar(base('lancamento_notas', {
      cards: [{ label: 'Notas em falta', value: 3 }],
      table: { rows: [
        { professor: 'Domingos Teixeira', disciplina: 'Língua Portuguesa', turma: '10.ª INF-A', em_falta: 1 },
        { professor: 'Domingos Teixeira', disciplina: 'Língua Portuguesa', turma: '11.ª INF-A', em_falta: 2 },
        { professor: 'Rosa Kiala', disciplina: 'Inglês', turma: '9.ª A', em_falta: 0 },
      ] },
    }));
    expect(r.reply).toMatch(/^Faltam lançar \*\*3 notas\*\*\. São todas de \*\*Domingos Teixeira\*\*/);
  });

  test('faltas e negativas: associação, não causa', () => {
    const r = narrative.narrar(base('faltas_e_resultados', { table: { rows: [
      { grupo: '0', com_negativas_pct: 25 }, { grupo: '6 ou mais', com_negativas_pct: 75 },
    ] } }));
    expect(r.reply).toMatch(/75 %.*25 %.*associação/);
  });

  test('sem dados: explica a limitação', () => {
    const r = narrative.narrar({ ...base('evolucao_aluno'), insufficientData: true, extra: { precisa: 'Indique o nome do aluno.' } });
    expect(r.reply).toBe('Indique o nome do aluno.');
    expect(r.suggestion).toBeNull();
  });

  test('aceitar a sugestão com «sim»', () => {
    expect(narrative.aceitaSugestao('Sim')).toBe(true);
    expect(narrative.aceitaSugestao('pode ser!')).toBe(true);
    expect(narrative.aceitaSugestao('sim, mas da 9.ª classe')).toBe(false);
  });
});

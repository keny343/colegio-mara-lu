const aiMetrics = require('../../../src/modules/ai/ai.metrics');
const extra = require('../../../src/modules/ai/ai.metrics.extra');

const disc = (id, nome, n) => ({ disciplina_id: id, disciplina: nome,
  notas: { 1: { parcial: n[0], trimestral: n[1] }, 2: { parcial: n[2], trimestral: n[3] }, 3: { parcial: n[4] ?? null, trimestral: n[5] ?? null } } });
const st = (id, nome, turma, classe, disciplinas) => ({ matricula_id: id, aluno_id: id, aluno: nome, turma, turma_id: turma === '9.ª A' ? 1 : 2, classe, disciplinas });
const MATRIZ = [
  st(1, 'Ana Bela Costa', '9.ª A', 9, [disc(1, 'Matemática', [16, 16, 17, 17]), disc(2, 'Física', [15, 15, 15, 15])]),
  st(2, 'Bruno Tchissola Neto', '9.ª A', 9, [disc(1, 'Matemática', [8, 8, 12, 12]), disc(2, 'Física', [9, 9, 9.5, 9.5])]),
  st(3, 'Carla Mendes Kiala', '9.ª B', 9, [disc(1, 'Matemática', [6, 6, 5, 5]), disc(2, 'Física', [7, 7, 6, 6])]),
  st(4, 'Dário Lopes', '5.ª A', 5, [disc(3, 'LP', [9, 9, 9, 9])]),
];
const metricas = extra.build({
  analyticsDb: { query: async () => [[]] }, timeout: 1000,
  loadStudentAcademicMatrix: async () => MATRIZ, loadTrimestreOutcomes: async () => [],
});

describe('BI Fase 3 — perguntas do plano chegam à métrica certa', () => {
  test.each([
    ['Quem são os cinco melhores alunos da 9.ª classe?', 'ranking_alunos'],
    ['Quais são os alunos com mais negativas na 8.ª classe?', 'ranking_alunos'],
    ['Que alunos melhoraram do primeiro para o segundo trimestre?', 'evolucao_alunos'],
    ['Quais são os alunos que apresentam maior risco de reprovação?', 'indice_risco'],
    ['Qual é a disciplina com pior desempenho na 10.ª classe?', 'media_por_disciplina'],
    ['Quais as disciplinas que os alunos têm mais dificuldade?', 'media_por_disciplina'],
    ['Quais são os melhores alunos?', 'ranking_alunos'],
    ['Quais são os alunos que estão próximos de atingir a nota positiva?', 'perto_da_positiva'],
    ['Quais são os professores com mais notas por lançar?', 'lancamento_notas'],
    ['Qual é o professor com maior número de alunos negativos?', 'professores_resumo'],
    ['Existem disciplinas sem professores atribuídos?', 'cobertura_docente'],
    ['Que professores leccionam mais turmas?', 'professores_resumo'],
    ['Qual é a melhor turma da 9.ª classe?', 'ranking_turmas'],
    ['Que turma apresenta melhores resultados?', 'ranking_turmas'],
    ['Qual é a turma com mais negativas?', 'ranking_turmas'],
    ['Qual é a turma que apresenta maior quantidade de avaliações incompletas?', 'completude_avaliacoes'],
    ['Existe alguma relação entre faltas e negativas?', 'faltas_e_resultados'],
    ['Quais são os alunos com mais faltas injustificadas?', 'faltas_alunos'],
    ['Qual é a taxa de conversão das inscrições?', 'inscricoes_detalhe'],
    ['Existem problemas nos dados académicos?', 'qualidade_dados'],
    ['Existem notas fora da escala permitida?', 'qualidade_dados'],
    ['Existem turmas sem professores?', 'cobertura_docente'],
    ['Qual é a taxa de recuperação?', 'evolucao_alunos'],
    ['Melhores alunos da 10.ª classe no 2.º trimestre', 'melhor_aluno_classe'],
    ['Mostra o painel da direcção', 'painel_direccao'],
  ])('%s → %s', (pergunta, id) => {
    expect(aiMetrics.matchMetric(pergunta)?.id).toBe(id);
  });
});

describe('BI Fase 3 — cálculos', () => {
  test('ranking dos melhores na 9.ª classe, top 2, em % da escala', async () => {
    const r = await metricas.ranking_alunos.run('os 2 melhores alunos da 9.ª classe');
    expect(r.table.rows.map((x) => x.aluno)).toEqual(['Ana Bela Costa', 'Bruno Tchissola Neto']);
    expect(r.table.rows[0].media).toBe('15,8 / 20');
    expect(r.period).toMatch(/9\.ª classe/);
  });

  test('distribuição por número de negativas não mistura escalas (5.ª: mínimo 5)', async () => {
    const r = await metricas.distribuicao_negativas.run('distribuição por número de negativas');
    const linha = (g) => r.table.rows.find((x) => x.grupo === g).alunos;
    expect(linha('0')).toBe(2); // Ana (9.ª) e Dário (5.ª, 9/10)
    expect(linha('1')).toBe(1); // Bruno: Física 9,3
    expect(linha('2')).toBe(1); // Carla
  });

  test('evolução e recuperação entre o 1.º e o 2.º trimestre', async () => {
    const r = await metricas.evolucao_alunos.run('alunos que melhoraram do primeiro para o segundo trimestre');
    const card = (l) => r.cards.find((c) => c.label.startsWith(l)).value;
    expect(card('Melhoraram')).toBe(1); // Bruno: 8,5 → 10,75 (≈ +11 pp)
    // negativas no 1.º: Bruno Mat e Fís, Carla Mat e Fís → recuperou Bruno Mat = 1/4
    expect(card('Taxa de recuperação')).toBe(25);
  });

  test('perto da positiva e desempenho consistentemente baixo', async () => {
    const perto = await metricas.perto_da_positiva.run('alunos perto da positiva');
    expect(perto.table.rows.map((x) => `${x.aluno}/${x.disciplina}`)).toEqual(['Bruno Tchissola Neto/Física']);
    const baixo = await metricas.desempenho_baixo_consistente.run('alunos com desempenho consistentemente baixo');
    expect(baixo.table.rows.map((x) => x.aluno)).toEqual(['Carla Mendes Kiala', 'Bruno Tchissola Neto']);
  });

  test('ranking de turmas da 9.ª classe e evolução de um aluno pelo nome', async () => {
    const t = await metricas.ranking_turmas.run('qual é a melhor turma da 9.ª classe');
    expect(t.cards[0]).toEqual({ label: 'Melhor turma', value: '9.ª A' });
    const a = await metricas.evolucao_aluno.run('evolução do aluno Bruno Tchissola');
    expect(a.period).toMatch(/^Bruno Tchissola Neto · 9\.ª A/);
    const semNome = await metricas.evolucao_aluno.run('evolução do aluno');
    expect(semNome.insufficientData).toBe(true);
  });

  test('top N por extenso', () => {
    expect(extra.extrairTopN('os cinco melhores alunos')).toBe(5);
    expect(extra.extrairTopN('top 3 turmas')).toBe(3);
    expect(extra.extrairTopN('melhores alunos')).toBe(10);
  });
});

describe('BI Fase 4 — análise combinada', () => {
  const composite = require('../../../src/modules/ai/ai.metrics.composite');
  const comp = composite.build({ metrics: { ...metricas,
    lancamento_notas: { run: async () => ({ cards: [{ label: 'Notas em falta', value: 3 }], rows: [{ professor: 'Prof X', turma: '9.ª B', em_falta: 3 }] }) },
    indice_risco: { run: async () => ({ rows: [{ aluno: 'Carla Mendes Kiala', nivel: 'alto' }] }) },
    media_por_disciplina: { run: async () => ({ rows: [{ etiqueta: 'Física — 1.º trimestre', resultados: 2, valor: 30, taxa_aprovacao: 0 }] }) },
    inscricoes_detalhe: { run: async () => ({ cards: [], rows: [] }) },
    qualidade_dados: { run: async () => ({ rows: [] }) },
    cobertura_docente: { run: async () => ({ cards: [], rows: [] }) },
    completude_avaliacoes: { run: async () => ({ cards: [], rows: [] }) },
    faltas_e_resultados: { run: async () => ({ rows: [] }) },
  }, loadStudentAcademicMatrix: async () => MATRIZ });

  test.each([
    ['Quais são as turmas com pior desempenho e quais disciplinas estão a contribuir para esse resultado?', 'turmas_e_disciplinas'],
    ['Que disciplinas estão a prejudicar mais a 8.ª classe?', 'turmas_e_disciplinas'],
    ['Existem professores com muitas notas por lançar e turmas com baixo aproveitamento?', 'professores_pendentes_e_turmas'],
    ['Faz um diagnóstico geral da escola', 'diagnostico_escola'],
    ['Quais são os principais problemas?', 'diagnostico_escola'],
  ])('%s → %s', (pergunta, id) => {
    expect(aiMetrics.matchMetric(pergunta)?.id).toBe(id);
  });

  test('pior turma e as disciplinas que mais pesam', async () => {
    const r = await comp.turmas_e_disciplinas.run('turmas com pior desempenho');
    expect(r.rows[0].turma).toBe('9.ª B');
    expect(r.rows[0].disciplinas).toMatch(/Matemática \(1 aluno\(s\)\)/);
  });

  test('professor com notas em falta numa turma abaixo da média merece atenção', async () => {
    const r = await comp.professores_pendentes_e_turmas.run('');
    expect(r.rows[0]).toMatchObject({ professor: 'Prof X', notas_em_falta: 3, atencao: 'sim' });
  });

  test('diagnóstico: prioridades e sem conclusões com amostras pequenas', async () => {
    const r = await comp.diagnostico_escola.run('');
    expect(r.rows[0].prioridade).toBe('alta');
    expect(r.rows.some((p) => p.area === 'Disciplinas')).toBe(false); // só 2 resultados
    expect(r.rows.some((p) => p.problema === 'Notas por lançar')).toBe(true);
  });
});

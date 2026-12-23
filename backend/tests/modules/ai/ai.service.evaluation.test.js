const aiService = require('../../../src/modules/ai/ai.service');
const aiTools = require('../../../src/modules/ai/ai.tools');

const aluno = { id: 7, role: 'aluno' };

function situacao(classe, notas) {
  return {
    matricula: { classe, turma: 'X', ano_letivo: 2026 },
    escala: { min: 0, max: classe <= 6 ? 10 : 20 },
    media_geral: '11.0',
    notas,
    faltas: { total: 0, justificadas: 0 },
  };
}
const nota = (disciplina, media, periodos = { '1PP': 1, '1PT': 1 }, medias = []) =>
  ({ disciplina, media: String(media), periodos, medias_trimestre: medias });

describe('Avaliação do aproveitamento do aluno (sem IA)', () => {
  afterEach(() => jest.restoreAllMocks());

  test('separa positivas, pontos de atenção e negativas com a escala certa', () => {
    const e = aiService.evaluateGrades(situacao(10, [
      nota('Inglês', 15), nota('Matemática', 11), nota('Física', 8),
      nota('Química', 13, { '1PP': 12, '1PT': 12, '2PP': 9 }, [{ trimestre: 1, media: 9 }]),
    ]));
    expect(e.minimo).toBe(10);
    expect(e.positivas.map((x) => x.disciplina)).toEqual(['Inglês']);
    expect(e.atencao.map((x) => x.disciplina)).toEqual(['Matemática', 'Química']);
    expect(e.negativas.map((x) => x.disciplina)).toEqual(['Física']);
    expect(e.porLancar).toEqual(['2.º trimestre']);
    expect(e.limiteRecurso).toBe(3);
  });

  test('no primário o mínimo é 5 e não há recurso', () => {
    const e = aiService.evaluateGrades(situacao(5, [nota('Matemática', 4.5)]));
    expect(e.minimo).toBe(5);
    expect(e.limiteRecurso).toBe(0);
  });

  test('«vou passar?» responde com a avaliação, sem chamar a IA', async () => {
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue(situacao(8, [
      nota('Matemática', 7), nota('Física', 8), nota('Química', 9), nota('Inglês', 14),
    ]));
    const result = await aiService.reply({ assistant: 'general', message: 'vou passar?', history: [], userRole: 'aluno', user: aluno });
    expect(result.reply).toContain('Neste momento');
    expect(result.reply).toContain('A situação é preocupante');
    expect(result.reply).toContain('mais do que as 2 que ainda permitem ir a recurso');
    expect(result.reply).toContain('Matemática e Física');
  });

  test('a lista de notas indica a escala e quantos pontos de atenção há', async () => {
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue(situacao(5, [nota('Língua Portuguesa', 5.8), nota('Matemática', 8)]));
    const result = await aiService.reply({ assistant: 'general', message: 'quais são as minhas notas', history: [], userRole: 'aluno', user: aluno });
    expect(result.reply).toContain('escala de 0 a 10');
    expect(result.reply).toContain('1 ponto(s) de atenção');
  });

  test('«isso é bom?» sobre o horário não repete o horário', async () => {
    expect(await aiService.routeWithoutAI('general', aluno, 'qual e o meu horario isso e bom')).toBeNull();
  });
});

describe('Faltas e educandos (sem IA)', () => {
  afterEach(() => jest.restoreAllMocks());

  test('limite do regulamento conforme as aulas por semana', () => {
    expect([1, 2, 3, 0].map(aiTools.limiteFaltas)).toEqual([3, 4, 5, 3]);
  });

  test('«tenho faltas a mais?» mostra injustificadas / limite e avisa quando atinge', async () => {
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue({ disciplinas: [
      { disciplina: 'Física', total: 5, justificadas: 1, injustificadas: 4, limite_por_trimestre: 4, situacao: 'atingiu o limite' },
      { disciplina: 'Inglês', total: 1, justificadas: 1, injustificadas: 0, limite_por_trimestre: 3, situacao: 'dentro do limite' },
    ] });
    const r = await aiService.reply({ assistant: 'general', message: 'tenho faltas a mais?', history: [], userRole: 'aluno', user: aluno });
    expect(r.reply).toContain('- Física: 4 / 4 — **atingiu o limite**');
    expect(r.reply).toContain('**Atenção:** em Física');
    expect(aiTools.executeTool).toHaveBeenCalledWith(aluno, 'general', 'minhas_faltas', {});
  });

  test('«quantas faltas ainda posso dar?» também mostra o limite', async () => {
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue({ disciplinas: [
      { disciplina: 'Inglês', total: 1, justificadas: 0, injustificadas: 1, limite_por_trimestre: 3, situacao: 'dentro do limite' },
    ] });
    const r = await aiService.reply({ assistant: 'general', message: 'Quantas faltas ainda posso dar?', history: [], userRole: 'aluno', user: aluno });
    expect(r.reply).toContain('- Inglês: 1 / 3');
  });

  test('o encarregado vê os seus educandos', async () => {
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue({ educandos: [
      { aluno: 'Ana', turma: '5.ª A', escala_maxima: 10, media_geral: 6.3, negativas: [], faltas_total: 2, faltas_injustificadas: 1, faltas_no_limite: [] },
      { aluno: 'Beto', turma: null },
    ] });
    const r = await aiService.reply({ assistant: 'general', message: 'como estão os meus filhos?', history: [], userRole: 'aluno', user: aluno });
    expect(r.reply).toContain('**Os seus 2 educandos:**');
    expect(r.reply).toContain('**Ana** — 5.ª A · média geral 6,3 (escala de 0 a 10)');
    expect(r.reply).toContain('**Beto** — ainda sem matrícula activa.');
  });
});

describe('Resumo para a direcção (sem IA)', () => {
  afterEach(() => jest.restoreAllMocks());
  const admin = { id: 1, role: 'admin' };
  const turma = (nome, classe, total, neg, extra = {}) => ({
    turma: nome, classe, minimo: classe <= 6 ? 5 : 10, alunos_total: total, alunos_com_negativas: neg,
    lista: [], provas_por_lancar: [], negativas_por_disciplina: [{ disciplina: 'Matemática', alunos: neg }],
    se_terminasse_hoje: { sem_negativas: total - neg, recurso: neg, sem_recurso: 0 }, ...extra,
  });

  test('«preciso de um resumo da 7.ª classe» responde com os números, sem pedir mais detalhes', async () => {
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue({ ambito: 'as turmas a que tem acesso', turmas: [
      turma('7.ª A', 7, 10, 5), turma('9.ª A', 9, 10, 4, { provas_por_lancar: [{ disciplina: 'Física', alunos: 10 }] }),
    ] });
    const r = await aiService.reply({ assistant: 'institutional', message: 'preciso de um resumo da 7.ª classe', history: [], userRole: 'admin', user: admin });
    expect(r.reply).toContain('**Resumo** (7.ª classe;');
    expect(r.reply).toContain('1 turma(s), 10 aluno(s)');
    expect(r.reply).toContain('5 aluno(s) com pelo menos uma negativa (50 %)');
    expect(r.reply).not.toContain('9.ª A');
  });

  test('um resumo de regulamento não é tratado como resumo de turmas', async () => {
    delete process.env.OPENAI_ENABLED;
    const spy = jest.spyOn(aiTools, 'executeTool');
    await aiService.reply({ assistant: 'institutional', message: 'resumo do regulamento de avaliação', history: [], userRole: 'admin', user: admin }).catch(() => null);
    expect(spy).not.toHaveBeenCalledWith(admin, 'institutional', 'alunos_em_risco', {});
  });
});

describe('Professores por curso, classe, turma ou disciplina (admin)', () => {
  afterEach(() => jest.restoreAllMocks());
  const admin = { id: 1, role: 'admin' };

  test('nomes sem acentos encontram o nome guardado', () => {
    const { matchStoredName } = aiTools;
    expect(matchStoredName('informatica', ['Ciências Económicas', 'Informática'])).toBe('Informática');
    expect(matchStoredName('fisica', ['Física'])).toBe('Física');
    expect(matchStoredName('9 a', ['7.ª A', '9.ª A'])).toBe('9.ª A');
    expect(matchStoredName('inexistente', ['Física'])).toBeNull();
  });

  test('«professores do curso de informática» filtra pelo curso', async () => {
    delete process.env.OPENAI_ENABLED;
    const spy = jest.spyOn(aiTools, 'executeTool').mockResolvedValue({
      filtros: { curso: 'Informática' },
      linhas: [{ professor: 'Nelson Cambuta', disciplinas_e_turmas: 'Redes de Computadores (10.ª INF-A)' }],
    });
    const r = await aiService.reply({ assistant: 'institutional', message: 'Quem são os professores do curso de informática', history: [], userRole: 'admin', user: admin });
    expect(spy).toHaveBeenCalledWith(admin, 'institutional', 'consultar_registos', expect.objectContaining({ filtros: { curso: 'informatica' } }));
    expect(r.reply).toContain('Professores do curso de Informática (1) e onde leccionam:');
  });

  test('«professores da 9.ª classe» filtra pela classe', async () => {
    delete process.env.OPENAI_ENABLED;
    const spy = jest.spyOn(aiTools, 'executeTool').mockResolvedValue({ filtros: { classe: 9 }, linhas: [{ professor: 'Rosa Kiala', disciplinas_e_turmas: 'Inglês (9.ª A)' }] });
    const r = await aiService.reply({ assistant: 'institutional', message: 'quem são os professores da 9.ª classe', history: [], userRole: 'admin', user: admin });
    expect(spy).toHaveBeenCalledWith(admin, 'institutional', 'consultar_registos', expect.objectContaining({ filtros: { classe: 9 } }));
    expect(r.reply).toContain('Professores da 9.ª classe (1)');
  });
});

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

const knowledge = require('../../../src/modules/ai/ai.knowledge');
const aiTools = require('../../../src/modules/ai/ai.tools');
const aiService = require('../../../src/modules/ai/ai.service');

const aluno = { id: 7, tipo: 'aluno', role: 'aluno' };

describe('Base de conhecimento (Fase 4)', () => {
  beforeEach(() => knowledge.resetCache());

  test('o ficheiro de fontes é válido e todas as leis têm referência e ligação', () => {
    const sources = knowledge.loadSources();
    expect(sources.length).toBeGreaterThanOrEqual(10);
    for (const s of sources.filter((x) => x.tipo === 'legislacao')) {
      expect(s.referencia).toMatch(/Decreto|Lei/);
      expect(s.url).toMatch(/^https:\/\//);
    }
  });

  test('normaliza acentos e ordinais', () => {
    expect(knowledge.normalize('Reclamação da 9.ª Classe')).toBe('reclamacao da 9 classe');
  });

  test.each([
    ['quantas negativas posso ter para ir a recurso na 9.ª classe', 'Exame de recurso'],
    ['como reclamar de uma nota', 'Reclamação e revisão de provas'],
    ['posso melhorar a minha nota', 'Exame de melhoria de nota'],
    ['faltei ao exame nacional, o que faço', 'Regulamento dos Exames Nacionais 2025-2026'],
  ])('«%s» encontra «%s»', (question, title) => {
    expect(knowledge.search(question)[0].titulo).toBe(title);
  });

  test('perguntas sem relação não devolvem nada', () => {
    expect(knowledge.search('qual é a cor do céu')).toEqual([]);
    expect(knowledge.search('')).toEqual([]);
  });

  test('em empate, a regra do sistema vem antes da legislação', () => {
    knowledge.setSourcesForTests([
      { slug: 'l', tipo: 'legislacao', titulo: 'Recurso lei', referencia: 'Decreto X', url: 'https://x', texto: 't', palavras_chave: 'recurso' },
      { slug: 's', tipo: 'sistema', titulo: 'Recurso sistema', referencia: 'Sistema', texto: 't', palavras_chave: 'recurso' },
    ]);
    expect(knowledge.search('recurso').map((r) => r.tipo)).toEqual(['sistema', 'legislacao']);
  });

  test('fontes mal formadas são rejeitadas', () => {
    expect(() => knowledge.setSourcesForTests([{ slug: 'x', tipo: 'blog', titulo: 'a', referencia: 'b', texto: 'c' }]))
      .toThrow(/tipo inválido/);
  });

  test('a ferramenta está disponível para todos e devolve referência e aviso', async () => {
    const raw = await aiTools.executeTool(aluno, 'general', 'pesquisar_regulamentos', JSON.stringify({ pergunta: 'reclamar de uma nota' }));
    expect(raw.resultados[0].referencia).toContain('art. 38.º');
    expect(raw.nota.join(' ')).toContain('secretaria');
  });

  test('a ferramenta indica quando não há fonte', async () => {
    const raw = await aiTools.executeTool(aluno, 'general', 'pesquisar_regulamentos', { pergunta: 'cor do céu' });
    expect(raw.resultados).toEqual([]);
    expect(raw.mensagem).toContain('secretaria');
  });

  test('sem IA, uma pergunta sobre reclamação mostra a regra com a fonte', async () => {
    delete process.env.OPENAI_ENABLED;
    const result = await aiService.reply({ assistant: 'general', message: 'Como posso reclamar de uma nota?', userRole: 'aluno' });
    expect(result.mode).toBe('mock');
    expect(result.reply).toContain('48 horas');
    expect(result.reply).toContain('Fonte: Decreto Executivo n.º 106/26');
  });

  test('perguntas gerais sobre avaliação continuam com o resumo do sistema', () => {
    expect(aiService.isRulesQuestion('Como funciona a avaliação e o recurso?')).toBe(false);
    expect(aiService.isRulesQuestion('Quantas negativas dão recurso?')).toBe(true);
    expect(aiService.isRulesQuestion('Qual é o meu horário?')).toBe(false);
  });
});

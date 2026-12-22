const aiRouting = require('../../../src/modules/ai/ai.routing');
const aiMemory = require('../../../src/modules/ai/ai.memory');
const db = require('../../../src/config/database');

const admin = { id: 1, role: 'admin' };
const aluno = { id: 7, role: 'aluno' };

describe('Integração entre assistentes', () => {
  afterEach(() => jest.restoreAllMocks());

  test('no Geral, pedidos de gráficos ou relatórios apontam para o BI (só para quem tem acesso)', () => {
    expect(aiRouting.suggestFor('general', 'Quero um gráfico a comparar as turmas', admin).assistant).toBe('bi');
    expect(aiRouting.suggestFor('general', 'Quero um gráfico a comparar as turmas', aluno)).toBeNull();
  });

  test('no BI, perguntas de "como fazer" apontam para o Geral e regras para o Institucional', () => {
    expect(aiRouting.suggestFor('bi', 'Como faço uma inscrição?', admin).assistant).toBe('general');
    expect(aiRouting.suggestFor('bi', 'O que diz o regulamento sobre melhoria de nota?', admin).assistant).toBe('institutional');
  });

  test('respostas já resolvidas com dados não levam dica; o próprio assistente não se sugere', () => {
    expect(aiRouting.suggestFor('general', 'relatório de notas', admin, { mode: 'data' })).toBeNull();
    expect(aiRouting.suggestFor('bi', 'compara as turmas', admin)).toBeNull();
  });

  test('a memória do utilizador é partilhada pelos três assistentes (só dele)', async () => {
    const query = jest.spyOn(db, 'query').mockResolvedValue([[{ id: 1, content: 'Sou da 10A', assistant: 'bi' }]]);
    const rows = await aiMemory.listAllMemories(7);
    expect(rows[0].content).toBe('Sou da 10A');
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('WHERE user_id = ?');
    expect(sql).not.toContain('assistant = ?');
    expect(params).toEqual([7]);
  });
});

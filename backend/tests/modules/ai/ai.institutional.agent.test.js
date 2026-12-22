jest.mock('../../../src/config/analyticsDatabase', () => ({
  isConfigured: jest.fn(() => true),
  query: jest.fn(),
}));

jest.mock('../../../src/modules/ai/ai.database', () => ({
  normalizeIdentifier: (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-PT'),
  getDatabaseSchema: jest.fn(),
  countTableFromQuestion: jest.fn(),
  executeReadOnlySql: jest.fn(),
}));

jest.mock('../../../src/modules/ai/ai.service', () => ({
  ASSISTANTS: {
    institutional: { id: 'institutional', label: 'Assistente institucional' },
  },
  reply: jest.fn(),
}));

const aiDatabase = require('../../../src/modules/ai/ai.database');
const aiService = require('../../../src/modules/ai/ai.service');
const aiBudget = require('../../../src/modules/ai/ai.budget');
const agent = require('../../../src/modules/ai/ai.institutional.agent');

describe('Institutional database agent', () => {
  const originalEnabled = process.env.OPENAI_ENABLED;
  const originalKey = process.env.OPENAI_API_KEY;
  const originalModel = process.env.OPENAI_MODEL;
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;
    global.fetch = jest.fn();
    jest.spyOn(aiBudget, 'reserveBudget').mockResolvedValue('reservation-test');
    jest.spyOn(aiBudget, 'settleBudget').mockResolvedValue(undefined);
    jest.spyOn(aiBudget, 'estimateCostUsd').mockReturnValue(0.001);
    jest.spyOn(aiBudget, 'calculateActualCost').mockReturnValue(0.0005);
    jest.spyOn(aiBudget, 'getModelPricing').mockReturnValue({ input: 0.1, output: 0.5 });
  });

  afterEach(() => {
    if (originalEnabled === undefined) delete process.env.OPENAI_ENABLED;
    else process.env.OPENAI_ENABLED = originalEnabled;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = originalModel;
    delete process.env.AI_FREE_SQL;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('answers simple table counts in demo mode using the read-only gateway', async () => {
    aiDatabase.getDatabaseSchema.mockResolvedValue({
      database: 'defaultdb',
      tables: [{ name: 'alunos', fields: [{ name: 'id', type: 'int' }] }],
      relations: [],
    });
    aiDatabase.countTableFromQuestion.mockResolvedValue({ table: 'alunos', total: 3003 });

    const result = await agent.reply({ message: 'Quantos alunos temos?' });

    expect(result.mode).toBe('mock');
    expect(result.reply).toContain('Existem 3003 alunos registados no sistema');
    expect(result.reply).not.toMatch(/tabela/);
    expect(aiDatabase.getDatabaseSchema).toHaveBeenCalledTimes(1);
    expect(aiDatabase.countTableFromQuestion).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('uses previous topic for an offline follow-up count question', async () => {
    aiDatabase.getDatabaseSchema.mockResolvedValue({
      database: 'defaultdb',
      tables: [{ name: 'alunos', fields: [{ name: 'id', type: 'int' }] }],
      relations: [],
    });
    aiDatabase.countTableFromQuestion.mockResolvedValue({ table: 'usuarios', role: 'professor', total: 8 });

    const result = await agent.reply({
      message: 'E quantos professores?',
      history: [{ role: 'user', content: 'Quantos alunos temos?' }],
    });

    expect(result.reply).toContain('Existem 8 professores no sistema');
    // O seguimento nomeia a sua própria entidade: não se junta "alunos",
    // o que tornaria a contagem ambígua e sem resposta.
    expect(aiDatabase.countTableFromQuestion).toHaveBeenCalledWith(
      'E quantos professores?',
      expect.any(Object)
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('explains when the dedicated read-only connection is not configured', async () => {
    aiDatabase.getDatabaseSchema.mockRejectedValue(
      Object.assign(new Error('not configured'), { code: 'ANALYTICS_DB_NOT_CONFIGURED' })
    );

    const result = await agent.reply({ message: 'Quantos alunos temos?' });

    expect(result.mode).toBe('mock');
    expect(result.reply).toContain('não consigo consultar os dados do colégio');
    expect(result.reply).not.toMatch(/DB_ANALYTICS|colegio_bi|Render|MySQL/);
  });

  test('uses existing institutional demo replies for questions outside simple count patterns', async () => {
    aiService.reply.mockResolvedValue({
      assistant: aiService.ASSISTANTS.institutional,
      mode: 'mock',
      reply: 'Existem três cursos.',
    });

    const result = await agent.reply({ message: 'Quais são os cursos?' });

    expect(result.reply).toBe('Existem três cursos.');
    expect(aiService.reply).toHaveBeenCalledWith(expect.objectContaining({
      assistant: 'institutional',
      userRole: 'admin',
    }));
  });

  test('parses the SQL plan as JSON and rejects invalid plans', () => {
    expect(agent.parsePlannedSql('{"sql":"SELECT * FROM alunos"}')).toBe('SELECT * FROM alunos');
    expect(() => agent.parsePlannedSql('não é JSON')).toThrow();
  });

  test('com IA activa, por omissão não usa SQL livre: delega nas ferramentas', async () => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'test-key';
    delete process.env.AI_FREE_SQL;
    aiService.reply.mockResolvedValue({ mode: 'openai', reply: 'ok' });
    const user = { id: 1, role: 'admin' };

    await agent.reply({ message: 'Quantos alunos da 10.ª classe temos?', userId: 1, user });

    expect(aiDatabase.getDatabaseSchema).not.toHaveBeenCalled();
    expect(aiDatabase.executeReadOnlySql).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(aiService.reply).toHaveBeenCalledWith(expect.objectContaining({
      assistant: 'institutional',
      user,
    }));
  });

  test('AI_FREE_SQL=true: uses two model calls, executes the read-only query and settles the budget', async () => {
    process.env.AI_FREE_SQL = 'true';
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'test-key';
    process.env.OPENAI_MODEL = 'gpt-6-luna';
    aiDatabase.getDatabaseSchema.mockResolvedValue({
      database: 'defaultdb',
      tables: [{ name: 'alunos', fields: [{ name: 'id', type: 'int' }] }],
      relations: [],
    });
    aiDatabase.executeReadOnlySql.mockResolvedValue({
      sql: 'SELECT COUNT(*) AS total FROM alunos LIMIT 100',
      rowCount: 1,
      rows: [{ total: 3003 }],
    });
    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          output_text: '{"sql":"SELECT COUNT(*) AS total FROM alunos"}',
          usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          output_text: 'Existem 3003 alunos registados.',
          usage: { input_tokens: 50, output_tokens: 15, total_tokens: 65 },
        }),
      });

    const result = await agent.reply({ message: 'Quantos alunos temos?' });

    expect(result.mode).toBe('openai');
    expect(result.reply).toContain('3003');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(aiDatabase.executeReadOnlySql).toHaveBeenCalledWith(
      'SELECT COUNT(*) AS total FROM alunos',
      expect.any(Object)
    );
    expect(aiBudget.reserveBudget).toHaveBeenCalledWith(expect.any(Number), {
      assistant: 'institutional', userId: null, model: 'gpt-6-luna',
    });
    expect(aiBudget.settleBudget).toHaveBeenCalledWith('reservation-test', 0.0005, {
      usage: { inputTokens: 150, outputTokens: 35, totalTokens: 185 }, estimated: false,
    });
  });
});

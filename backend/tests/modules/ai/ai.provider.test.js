const aiEngine = require('../../../src/modules/ai/ai.engine');
const aiBudget = require('../../../src/modules/ai/ai.budget');
const aiClient = require('../../../src/modules/ai/ai.client');

const ok = (usage) => ({
  ok: true,
  status: 200,
  json: async () => ({ output_text: 'Olá!', usage }),
});

describe('Fornecedores de IA', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.OPENAI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENAI_MODEL;
    delete process.env.AI_REASONING_EFFORT;
    process.env.OPENAI_ENABLED = 'true';
    jest.spyOn(aiBudget, 'reserveBudget').mockResolvedValue('reserva');
    jest.spyOn(aiBudget, 'settleBudget').mockResolvedValue(undefined);
    jest.spyOn(aiBudget, 'releaseBudget').mockResolvedValue(undefined);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('Groq (plano gratuito)', () => {
    beforeEach(() => {
      process.env.AI_PROVIDER = 'groq';
      process.env.GROQ_API_KEY = 'gsk-teste';
    });

    test('usa o endpoint da Groq, a chave GROQ_API_KEY e o modelo por omissão', async () => {
      global.fetch = jest.fn().mockResolvedValue(ok({ input_tokens: 10, output_tokens: 5, total_tokens: 15 }));
      const result = await aiEngine.respond({
        assistant: 'general',
        instructions: 'x',
        input: [{ role: 'user', content: 'Olá' }],
      });

      const [url, options] = global.fetch.mock.calls[0];
      const body = JSON.parse(options.body);
      expect(url).toBe('https://api.groq.com/openai/v1/responses');
      expect(options.headers.Authorization).toBe('Bearer gsk-teste');
      expect(body.model).toBe('openai/gpt-oss-120b');
      expect(body.store).toBeUndefined();
      expect(body.reasoning).toEqual({ effort: 'low' });
      expect(result.costUsd).toBe(0);
      expect(result.reservedUsd).toBe(0);
    });

    test('o orçamento continua a registar a chamada, com custo 0', async () => {
      global.fetch = jest.fn().mockResolvedValue(ok({ input_tokens: 10, output_tokens: 5, total_tokens: 15 }));
      await aiEngine.respond({ assistant: 'bi', instructions: 'x', input: [] });
      expect(aiBudget.reserveBudget).toHaveBeenCalledWith(0, expect.objectContaining({ assistant: 'bi' }));
      expect(aiBudget.settleBudget).toHaveBeenCalledWith('reserva', 0, expect.objectContaining({ estimated: false }));
    });

    test('modelo sem raciocínio não recebe o parâmetro reasoning', async () => {
      process.env.OPENAI_MODEL = 'llama-3.3-70b-versatile';
      global.fetch = jest.fn().mockResolvedValue(ok(null));
      await aiEngine.respond({ assistant: 'general', instructions: 'x', input: [] });
      expect(JSON.parse(global.fetch.mock.calls[0][1].body).reasoning).toBeUndefined();
    });

    test('a verificação do modelo codifica o id com "/"', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 });
      await aiClient.retrieveModel('openai/gpt-oss-120b');
      expect(global.fetch.mock.calls[0][0]).toBe('https://api.groq.com/openai/v1/models/openai/gpt-oss-120b');
    });

    test('o diagnóstico mostra o fornecedor e o plano gratuito, sem a chave', async () => {
      const status = await aiEngine.getStatus();
      expect(status).toMatchObject({
        providerId: 'groq',
        providerSupported: true,
        freePlan: true,
        apiKeyConfigured: true,
        model: 'openai/gpt-oss-120b',
        modelPriced: true,
        mode: 'openai',
      });
      expect(JSON.stringify(status)).not.toContain('gsk-teste');
    });

    test('sem GROQ_API_KEY fica em modo de demonstração (a chave da OpenAI não serve)', async () => {
      delete process.env.GROQ_API_KEY;
      process.env.OPENAI_API_KEY = 'sk-openai';
      expect(aiEngine.isEnabled()).toBe(false);
    });
  });

  test('fornecedor desconhecido nunca é contactado', async () => {
    process.env.AI_PROVIDER = 'https://exemplo.malicioso';
    process.env.OPENAI_API_KEY = 'sk-openai';
    global.fetch = jest.fn();
    expect(aiEngine.isEnabled()).toBe(false);
    const status = await aiEngine.getStatus({ probe: true });
    expect(status).toMatchObject({ providerSupported: false, mode: 'mock' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('por omissão continua a usar a OpenAI, com store: false', async () => {
    delete process.env.AI_PROVIDER;
    process.env.OPENAI_API_KEY = 'sk-openai';
    process.env.OPENAI_MODEL = 'gpt-6-luna';
    global.fetch = jest.fn().mockResolvedValue(ok({ input_tokens: 1, output_tokens: 1, total_tokens: 2 }));
    await aiEngine.respond({ assistant: 'general', instructions: 'x', input: [] });
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(JSON.parse(options.body).store).toBe(false);
  });
});

const aiEngine = require('../../../src/modules/ai/ai.engine');
const aiBudget = require('../../../src/modules/ai/ai.budget');

const okResponse = (text, usage) => ({
  ok: true,
  status: 200,
  json: async () => ({ output_text: text, usage }),
});

describe('Motor de IA partilhado', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'test-key';
    process.env.OPENAI_MODEL = 'gpt-6-luna';
    jest.spyOn(aiBudget, 'reserveBudget').mockResolvedValue('reserva');
    jest.spyOn(aiBudget, 'settleBudget').mockResolvedValue(undefined);
    jest.spyOn(aiBudget, 'releaseBudget').mockResolvedValue(undefined);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('configuração', () => {
    test('exige flag, chave e fetch para activar a OpenAI', () => {
      expect(aiEngine.isEnabled()).toBe(true);
      process.env.OPENAI_ENABLED = 'false';
      expect(aiEngine.isEnabled()).toBe(false);
      process.env.OPENAI_ENABLED = 'true';
      delete process.env.OPENAI_API_KEY;
      expect(aiEngine.isEnabled()).toBe(false);
    });

    test('usa o modelo por omissão quando OPENAI_MODEL está vazio', () => {
      process.env.OPENAI_MODEL = '   ';
      expect(aiEngine.getConfiguredModel()).toBe(aiEngine.DEFAULT_MODEL);
    });

    test('recusa modelos sem preço no controlo de custos', () => {
      process.env.OPENAI_MODEL = 'modelo-desconhecido';
      expect(() => aiEngine.resolveModel()).toThrow(
        expect.objectContaining({ status: 503, code: 'AI_MODEL_NOT_PRICED' })
      );
    });

    test('normaliza o histórico: só papéis válidos, últimos 10, texto aparado', () => {
      const history = [
        { role: 'system', content: 'ignorar' },
        { role: 'user', content: '  olá  ' },
        { role: 'assistant', content: '' },
        ...Array.from({ length: 12 }, (_, i) => ({ role: 'user', content: `m${i}` })),
      ];
      const result = aiEngine.normalizeHistory(history);
      expect(result).toHaveLength(10);
      expect(result.every((item) => item.role === 'user')).toBe(true);
      expect(result[result.length - 1].content).toBe('m11');
    });
  });

  describe('sessões com consumo medido', () => {
    test('várias chamadas partilham uma reserva e liquidam o consumo somado', async () => {
      global.fetch = jest.fn()
        .mockResolvedValueOnce(okResponse('a', { input_tokens: 100, output_tokens: 10, total_tokens: 110 }))
        .mockResolvedValueOnce(okResponse('b', { input_tokens: 50, output_tokens: 25, total_tokens: 75 }));

      const session = await aiEngine.openSession({
        assistant: 'institutional', userId: 7, model: 'gpt-6-luna', reservedCost: 0.01,
      });
      await session.call({ instructions: 'x', input: [{ role: 'user', content: 'q' }] });
      await session.call({ instructions: 'y', input: [{ role: 'user', content: 'q' }] });
      const settled = await session.finish();

      expect(aiBudget.reserveBudget).toHaveBeenCalledTimes(1);
      expect(settled.usage).toEqual({ inputTokens: 150, outputTokens: 35, totalTokens: 185 });
      expect(aiBudget.settleBudget).toHaveBeenCalledWith('reserva', settled.costUsd, {
        usage: { inputTokens: 150, outputTokens: 35, totalTokens: 185 },
        estimated: false,
      });
      expect(session.calls).toBe(2);
    });

    test('sem dados de consumo, cobra a reserva como estimativa', async () => {
      global.fetch = jest.fn().mockResolvedValue(okResponse('a', undefined));
      const session = await aiEngine.openSession({
        assistant: 'general', model: 'gpt-6-luna', reservedCost: 0.02,
      });
      await session.call({ instructions: 'x', input: [] });
      const settled = await session.finish();
      expect(settled).toMatchObject({ costUsd: 0.02, estimated: true });
    });

    test('pedido recusado pelo fornecedor antes de executar: liberta a reserva', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401 });
      const session = await aiEngine.openSession({
        assistant: 'general', model: 'gpt-6-luna', reservedCost: 0.02,
      });
      const error = await session.call({ instructions: 'x', input: [] }).catch((e) => e);
      await session.fail(error);
      expect(aiBudget.releaseBudget).toHaveBeenCalledWith('reserva');
      expect(aiBudget.settleBudget).not.toHaveBeenCalled();
    });

    test('falha depois de uma chamada bem-sucedida cobra o consumo real', async () => {
      global.fetch = jest.fn()
        .mockResolvedValueOnce(okResponse('a', { input_tokens: 40, output_tokens: 4, total_tokens: 44 }))
        .mockResolvedValueOnce({ ok: false, status: 400 });
      const session = await aiEngine.openSession({
        assistant: 'institutional', model: 'gpt-6-luna', reservedCost: 0.05,
      });
      await session.call({ instructions: 'x', input: [] });
      const error = await session.call({ instructions: 'y', input: [] }).catch((e) => e);
      await session.fail(error);
      expect(aiBudget.releaseBudget).not.toHaveBeenCalled();
      expect(aiBudget.settleBudget).toHaveBeenCalledWith('reserva', expect.any(Number), {
        usage: { inputTokens: 40, outputTokens: 4, totalTokens: 44 },
        estimated: false,
      });
    });

    test('timeout sem prova de consumo cobra a reserva', async () => {
      global.fetch = jest.fn().mockRejectedValue(Object.assign(new Error('t'), { name: 'TimeoutError' }));
      const session = await aiEngine.openSession({
        assistant: 'bi', model: 'gpt-6-luna', reservedCost: 0.03,
      });
      const error = await session.call({ instructions: 'x', input: [] }).catch((e) => e);
      await session.fail(error);
      expect(aiBudget.settleBudget).toHaveBeenCalledWith('reserva', 0.03, { estimated: true });
    });

    test('falha na gravação do custo após sucesso devolve 503 e não liberta a reserva', async () => {
      global.fetch = jest.fn().mockResolvedValue(okResponse('a', { input_tokens: 1, output_tokens: 1, total_tokens: 2 }));
      aiBudget.settleBudget.mockRejectedValueOnce(new Error('db down'));
      const session = await aiEngine.openSession({
        assistant: 'general', model: 'gpt-6-luna', reservedCost: 0.01,
      });
      await session.call({ instructions: 'x', input: [] });
      await expect(session.finish()).rejects.toMatchObject({ status: 503, code: 'AI_BUDGET_SETTLE_FAILED' });
      expect(aiBudget.releaseBudget).not.toHaveBeenCalled();
    });

    test('uma sessão encerrada não aceita novas chamadas', async () => {
      global.fetch = jest.fn().mockResolvedValue(okResponse('a', { input_tokens: 1, output_tokens: 1, total_tokens: 2 }));
      const session = await aiEngine.openSession({
        assistant: 'general', model: 'gpt-6-luna', reservedCost: 0.01,
      });
      await session.call({ instructions: 'x', input: [] });
      await session.finish();
      await expect(session.call({ instructions: 'x', input: [] })).rejects.toThrow('encerrada');
    });
  });

  describe('respond', () => {
    test('reserva, chama o modelo uma vez e devolve custo e modelo', async () => {
      global.fetch = jest.fn().mockResolvedValue(okResponse('Olá!', { input_tokens: 10, output_tokens: 5, total_tokens: 15 }));
      const result = await aiEngine.respond({
        assistant: 'general',
        userId: 1,
        instructions: 'És um assistente.',
        input: [{ role: 'user', content: 'Olá' }],
      });
      expect(result).toMatchObject({ text: 'Olá!', model: 'gpt-6-luna' });
      expect(result.usage.totalTokens).toBe(15);
      expect(result.reservedUsd).toBeGreaterThan(0);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('erros públicos', () => {
    test('timeout recebe mensagem clara e código de auditoria', () => {
      const error = aiEngine.toPublicError(Object.assign(new Error('x'), { name: 'TimeoutError' }));
      expect(error).toMatchObject({ status: 503, code: 'OPENAI_TIMEOUT' });
      expect(error.message).toContain('demorou demasiado');
    });

    test('preserva estado e código das falhas classificadas', () => {
      const error = aiEngine.toPublicError(Object.assign(new Error('falhou'), { status: 502, code: 'OPENAI_HTTP_500' }));
      expect(error).toMatchObject({ status: 502, code: 'OPENAI_HTTP_500', message: 'falhou' });
    });
  });

  describe('diagnóstico', () => {
    test('nunca devolve a chave API', async () => {
      process.env.OPENAI_API_KEY = 'sk-segredo-muito-secreto';
      const status = await aiEngine.getStatus();
      expect(JSON.stringify(status)).not.toContain('sk-segredo');
      expect(status).toMatchObject({
        apiKeyConfigured: true,
        model: 'gpt-6-luna',
        modelPriced: true,
        mode: 'openai',
        provider: { status: 'skipped' },
      });
    });

    test('a verificação do fornecedor usa GET /v1/models sem consumir tokens', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 });
      const status = await aiEngine.getStatus({ probe: true });
      const [url, options] = global.fetch.mock.calls[0];
      expect(url).toBe('https://api.openai.com/v1/models/gpt-6-luna');
      expect(options.method).toBe('GET');
      expect(status.provider).toEqual({ status: 'ok' });
    });

    test.each([
      [401, 'OPENAI_AUTH_REJECTED'],
      [404, 'OPENAI_MODEL_NOT_FOUND'],
      [500, 'OPENAI_HTTP_500'],
    ])('classifica a resposta %i do fornecedor como %s', async (httpStatus, code) => {
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: httpStatus });
      const status = await aiEngine.getStatus({ probe: true });
      expect(status.provider).toEqual({ status: 'error', code });
    });

    test('em modo de demonstração não contacta o fornecedor', async () => {
      process.env.OPENAI_ENABLED = 'false';
      global.fetch = jest.fn();
      const status = await aiEngine.getStatus({ probe: true });
      expect(status.mode).toBe('mock');
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });
});

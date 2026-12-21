const aiService = require('../../../src/modules/ai/ai.service');
const aiBudget = require('../../../src/modules/ai/ai.budget');

describe('Orçamento perante falhas da OpenAI', () => {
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

  const ask = () => aiService.reply({ assistant: 'general', message: 'Olá' });

  test.each([400, 401, 403, 404, 422])('liberta a reserva num erro %i', async (status) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status });

    await expect(ask()).rejects.toMatchObject({ status: 502, code: `OPENAI_HTTP_${status}` });
    expect(aiBudget.releaseBudget).toHaveBeenCalledWith('reserva');
    expect(aiBudget.settleBudget).not.toHaveBeenCalled();
  });

  test('cobra o consumo real quando a resposta vem vazia', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        output: [],
        incomplete_details: { reason: 'max_output_tokens' },
        usage: { input_tokens: 100, output_tokens: 400, total_tokens: 500 },
      }),
    });

    await expect(ask()).rejects.toMatchObject({ status: 502, code: 'OPENAI_OUTPUT_LIMIT' });
    expect(aiBudget.settleBudget).toHaveBeenCalledWith('reserva', expect.any(Number), {
      usage: { inputTokens: 100, outputTokens: 400, totalTokens: 500 },
      estimated: false,
    });
  });

  test('cobra a reserva quando há timeout', async () => {
    global.fetch = jest.fn().mockRejectedValue(
      Object.assign(new Error('timeout'), { name: 'TimeoutError' })
    );

    await expect(ask()).rejects.toMatchObject({ status: 503 });
    expect(aiBudget.settleBudget).toHaveBeenCalledWith('reserva', expect.any(Number), {
      estimated: true,
    });
    expect(aiBudget.releaseBudget).not.toHaveBeenCalled();
  });
});
const aiEngine = require('../../../src/modules/ai/ai.engine');
const aiBudget = require('../../../src/modules/ai/ai.budget');

const reply = (payload) => ({ ok: true, status: 200, json: async () => payload });
const toolCall = (name, args, id = 'c1') => reply({
  output: [{ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) }],
  usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110 },
});
const finalText = (text) => reply({ output_text: text, usage: { input_tokens: 150, output_tokens: 40, total_tokens: 190 } });

const TOOLS = [{ type: 'function', name: 'regras_avaliacao', description: 'x', parameters: { type: 'object', properties: {} } }];

describe('Motor — conversa com ferramentas', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.AI_PROVIDER = 'groq';
    process.env.GROQ_API_KEY = 'gsk-teste';
    process.env.OPENAI_MODEL = 'openai/gpt-oss-120b';
    jest.spyOn(aiBudget, 'reserveBudget').mockResolvedValue('reserva');
    jest.spyOn(aiBudget, 'settleBudget').mockResolvedValue(undefined);
    jest.spyOn(aiBudget, 'releaseBudget').mockResolvedValue(undefined);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('o modelo pede uma ferramenta, recebe o resultado e responde', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(toolCall('regras_avaliacao', {}))
      .mockResolvedValueOnce(finalText('Na 10.ª classe aprova-se com 10.'));
    const execute = jest.fn().mockResolvedValue({ regras: ['aprova com 10'] });

    const result = await aiEngine.respondWithTools({
      assistant: 'general',
      userId: 1,
      instructions: 'x',
      input: [{ role: 'user', content: 'Com quanto se passa?' }],
      tools: TOOLS,
      execute,
    });

    expect(result.text).toBe('Na 10.ª classe aprova-se com 10.');
    expect(result.toolsUsed).toEqual(['regras_avaliacao']);
    expect(execute).toHaveBeenCalledWith('regras_avaliacao', '{}');

    const first = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(first.tools).toEqual(TOOLS);
    const second = JSON.parse(global.fetch.mock.calls[1][1].body);
    expect(second.input.slice(-2)).toEqual([
      { type: 'function_call', call_id: 'c1', name: 'regras_avaliacao', arguments: '{}' },
      { type: 'function_call_output', call_id: 'c1', output: '{"regras":["aprova com 10"]}' },
    ]);

    // Uma única reserva para a conversa inteira, com o consumo somado.
    expect(aiBudget.reserveBudget).toHaveBeenCalledTimes(1);
    expect(aiBudget.settleBudget).toHaveBeenCalledWith('reserva', 0, expect.objectContaining({
      usage: { inputTokens: 250, outputTokens: 50, totalTokens: 300 },
    }));
  });

  test('limita as rondas: na última chamada já não oferece ferramentas', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(toolCall('regras_avaliacao', {}, 'a'))
      .mockResolvedValueOnce(toolCall('regras_avaliacao', {}, 'b'))
      .mockResolvedValueOnce(finalText('Resposta final.'));
    const execute = jest.fn().mockResolvedValue({ ok: true });

    const result = await aiEngine.respondWithTools({
      assistant: 'general', instructions: 'x', input: [], tools: TOOLS, execute, maxRounds: 2,
    });

    expect(result.text).toBe('Resposta final.');
    expect(execute).toHaveBeenCalledTimes(2);
    expect(JSON.parse(global.fetch.mock.calls[2][1].body).tools).toBeUndefined();
  });

  test('se o fornecedor recusar ferramentas logo no início, responde sem elas', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: false, status: 400 })
      .mockResolvedValueOnce(finalText('Resposta sem ferramentas.'));
    const result = await aiEngine.respondWithTools({
      assistant: 'general', instructions: 'x', input: [], tools: TOOLS, execute: jest.fn(),
    });
    expect(result.text).toBe('Resposta sem ferramentas.');
    expect(JSON.parse(global.fetch.mock.calls[1][1].body).tools).toBeUndefined();
  });

  test('falha a meio cobra só o consumo conhecido e não deixa a reserva pendurada', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(toolCall('regras_avaliacao', {}))
      .mockResolvedValueOnce({ ok: false, status: 400 });
    await expect(aiEngine.respondWithTools({
      assistant: 'general', instructions: 'x', input: [], tools: TOOLS, execute: async () => ({}),
    })).rejects.toMatchObject({ code: 'OPENAI_HTTP_400' });
    expect(aiBudget.settleBudget).toHaveBeenCalledWith('reserva', 0, expect.objectContaining({ estimated: false }));
  });

  test('sem ferramentas, comporta-se como uma resposta simples', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(finalText('Olá!'));
    const result = await aiEngine.respondWithTools({
      assistant: 'general', instructions: 'x', input: [], tools: [], execute: jest.fn(),
    });
    expect(result).toMatchObject({ text: 'Olá!', toolsUsed: [] });
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).tools).toBeUndefined();
  });
});

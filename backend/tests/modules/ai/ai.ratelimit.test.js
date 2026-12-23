const aiService = require('../../../src/modules/ai/ai.service');
const aiEngine = require('../../../src/modules/ai/ai.engine');

const admin = { id: 1, role: 'admin' };
const limite = (retryAfterSeconds = null) =>
  Object.assign(new Error('limite'), { code: 'OPENAI_HTTP_429', status: 503, retryAfterSeconds });

describe('limite por minuto do fornecedor de IA (429)', () => {
  beforeEach(() => {
    jest.spyOn(aiEngine, 'isEnabled').mockReturnValue(true);
  });
  afterEach(() => jest.restoreAllMocks());

  test('sem espera curta, responde com um aviso em vez de erro', async () => {
    jest.spyOn(aiEngine, 'respondWithTools').mockRejectedValue(limite(40));
    const r = await aiService.reply({ assistant: 'institutional', message: 'explica-me a estratégia do colégio para o próximo ano', history: [], userRole: 'admin', user: admin });
    expect(r.mode).toBe('limit');
    expect(r.reply).toMatch(/pausa de cerca de \*\*1 minuto\*\*/);
  });

  test('com espera curta, espera e tenta de novo', async () => {
    jest.useFakeTimers();
    const call = jest.spyOn(aiEngine, 'respondWithTools')
      .mockRejectedValueOnce(limite(2))
      .mockResolvedValueOnce({ text: 'Resposta depois da pausa.', toolsUsed: [] });
    const p = aiService.reply({ assistant: 'institutional', message: 'explica-me a estratégia do colégio para o próximo ano', history: [], userRole: 'admin', user: admin });
    await jest.advanceTimersByTimeAsync(2100);
    const r = await p;
    jest.useRealTimers();
    expect(call).toHaveBeenCalledTimes(2);
    expect(r.reply).toBe('Resposta depois da pausa.');
  });

  test('perguntas de regulamento são respondidas com as fontes durante o limite', async () => {
    jest.spyOn(aiEngine, 'respondWithTools').mockRejectedValue(limite());
    const r = await aiService.reply({ assistant: 'institutional', message: 'o que diz o regulamento sobre a melhoria de nota?', history: [], userRole: 'admin', user: admin });
    expect(r.mode).toBe('limit');
    expect(r.reply).toMatch(/Decreto Executivo|Fonte/);
  });
});

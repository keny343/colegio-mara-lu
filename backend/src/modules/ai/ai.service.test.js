const aiService = require('./ai.service');

describe('AI service — modo de demonstração', () => {
  test('responde ao assistente geral sem chamar serviços externos', async () => {
    const result = await aiService.reply({
      assistant: 'general',
      message: 'Explica o que é uma API',
    });

    expect(result.mode).toBe('mock');
    expect(result.assistant.id).toBe('general');
    expect(result.reply).toContain('modo de demonstração');
  });

  test('devolve informação institucional conhecida sobre os períodos', async () => {
    const result = await aiService.reply({
      assistant: 'institutional',
      message: 'Quais são os períodos?',
    });

    expect(result.reply).toContain('1PP, 1PT, 2PP, 2PT, 3PP e 3PT');
  });

  test('não inventa indicadores no assistente BI', async () => {
    const result = await aiService.reply({
      assistant: 'bi',
      message: 'Qual é a taxa de aprovação?',
    });

    expect(result.reply).toContain('não apresentarei números');
  });

  test('rejeita mensagens vazias', async () => {
    await expect(aiService.reply({
      assistant: 'general',
      message: '   ',
    })).rejects.toMatchObject({ status: 400 });
  });

  test('rejeita mensagens demasiado longas', async () => {
    await expect(aiService.reply({
      assistant: 'general',
      message: 'a'.repeat(aiService.MAX_MESSAGE_LENGTH + 1),
    })).rejects.toMatchObject({ status: 413 });
  });

  test('rejeita assistentes desconhecidos', async () => {
    await expect(aiService.reply({
      assistant: 'unknown',
      message: 'Olá',
    })).rejects.toMatchObject({ status: 404 });
  });
});

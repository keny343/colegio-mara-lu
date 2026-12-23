const aiService = require('../../../src/modules/ai/ai.service');
const aiBudget = require('../../../src/modules/ai/ai.budget');
const db = require('../../../src/config/database');

describe('AI service — modo de demonstração e integração', () => {
  const originalEnabled = process.env.OPENAI_ENABLED;
  const originalKey = process.env.OPENAI_API_KEY;
  const originalModel = process.env.OPENAI_MODEL;
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.spyOn(aiBudget, 'reserveBudget').mockResolvedValue('reservation-test');
    jest.spyOn(aiBudget, 'settleBudget').mockResolvedValue(undefined);
    jest.spyOn(aiBudget, 'releaseBudget').mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalEnabled === undefined) delete process.env.OPENAI_ENABLED;
    else process.env.OPENAI_ENABLED = originalEnabled;

    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;

    if (originalModel === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = originalModel;

    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('responde ao assistente geral sem chamar serviços externos por omissão', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;

    const result = await aiService.reply({
      assistant: 'general',
      message: 'Explica o que é uma API',
      userRole: 'aluno',
    });

    expect(result.mode).toBe('mock');
    expect(result.assistant.id).toBe('general');
    expect(result.reply).toMatch(/demonstração|perfil actual/i);
  });

  test('mantém o contexto de inscrição em perguntas de seguimento no modo sem OpenAI', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;

    const result = await aiService.reply({
      assistant: 'general',
      message: 'E onde acompanho?',
      history: [{ role: 'user', content: 'Como faço uma inscrição?' }],
      userRole: 'aluno',
    });

    expect(result.mode).toBe('mock');
    expect(result.reply).toContain('/portal/inscricoes');
  });

  test('continua o tema da inscrição depois de um cumprimento (perfil admin)', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;

    const result = await aiService.reply({
      assistant: 'general',
      message: 'E onde acompanho?',
      history: [
        { role: 'user', content: 'Como faço uma inscrição?' },
        { role: 'assistant', content: 'Abra /inscricao.' },
        { role: 'user', content: 'ola' },
        { role: 'assistant', content: 'Olá!' },
      ],
      userRole: 'admin',
    });

    expect(result.reply).toContain('/admin/inscricoes');
    expect(result.reply).not.toContain('/admin/usuarios');
  });

  test('mantém o contexto quando o seguimento não começa por conjunção', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;

    const result = await aiService.reply({
      assistant: 'general',
      message: 'onde acompanho',
      history: [{ role: 'user', content: 'Como faço uma inscrição?' }],
      userRole: 'admin',
    });

    expect(result.mode).toBe('mock');
    expect(result.reply).toContain('/admin/inscricoes');
    expect(result.reply).toContain('/admin/academico');
  });

  test('não reutiliza a intenção de palavras-passe numa nova pergunta sobre notas', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;

    const result = await aiService.reply({
      assistant: 'general',
      message: 'Onde consulto as notas?',
      history: [
        { role: 'user', content: 'Mostra-me a palavra-passe de um aluno.' },
        { role: 'assistant', content: 'Por segurança, não é possível consultar nem revelar palavras-passe.' },
      ],
      userRole: 'admin',
    });

    expect(result.reply).toContain('/admin/notas');
    expect(result.reply).not.toMatch(/palavras-passe|credenciais são privadas/i);
  });

  test('adapta o assistente geral ao perfil administrador', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;

    const result = await aiService.reply({
      assistant: 'general',
      message: 'Como navego nos módulos?',
      userRole: 'admin',
    });

    expect(result.mode).toBe('mock');
    expect(result.reply).toMatch(/admin|Assistentes IA/i);
  });

  test('devolve informação institucional conhecida sobre os períodos', async () => {
    const result = await aiService.reply({
      assistant: 'institutional',
      message: 'Quais são os períodos?',
    });

    expect(result.reply).toContain('1PP, 1PT, 2PP, 2PT, 3PP e 3PT');
  });

  test('consulta o catálogo de cursos em modo de demonstração sem chamar a OpenAI', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;
    global.fetch = jest.fn();
    jest.spyOn(db, 'query')
      .mockResolvedValueOnce([[
        { nome: 'Informática', descricao: 'Curso técnico' },
      ]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);

    const result = await aiService.reply({
      assistant: 'institutional',
      message: 'Que cursos existem?',
      userRole: 'aluno',
    });

    expect(result.mode).toBe('mock');
    expect(result.reply).toContain('Informática');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(db.query).toHaveBeenCalledTimes(3);
  });

  test('explica as regras de avaliação implementadas sem inventar dados individuais', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;

    const result = await aiService.reply({
      assistant: 'institutional',
      message: 'Como funciona a avaliação e a segunda chamada?',
      userRole: 'aluno',
    });

    expect(result.mode).toBe('mock');
    expect(result.reply).toContain('70% da média da escola');
    expect(result.reply).toContain('2.ª chamada');
    expect(result.reply).toContain('contacte a administração');
  });

  test('uma pergunta sobre recurso não é confundida com uma pergunta sobre cursos', async () => {
    delete process.env.OPENAI_ENABLED;
    delete process.env.OPENAI_API_KEY;
    jest.spyOn(db, 'query')
      .mockResolvedValueOnce([[{ nome: 'Informática', descricao: 'Curso técnico' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);

    const result = await aiService.reply({
      assistant: 'institutional',
      message: 'Como funciona a avaliação e o recurso?',
      userRole: 'admin',
    });

    expect(result.reply).not.toContain('CATÁLOGO ACTUAL DE CURSOS');
    expect(result.reply).toContain('Quanto a recurso');
    expect(result.reply).toContain('0 a 20');
  });

  test('o assistente BI não inventa indicadores sem ligação analítica', async () => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'test-key';
    global.fetch = jest.fn();

    const analyticsDb = require('../../../src/config/analyticsDatabase');
    jest.spyOn(analyticsDb, 'isConfigured').mockReturnValue(false);

    const result = await aiService.reply({
      assistant: 'bi',
      message: 'Qual é a taxa de aprovação?',
    });

    expect(result.mode).toBe('mock');
    expect(result.reply).toMatch(/não apresento números inventados|DB_ANALYTICS_/i);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('envia contexto institucional e orientação do perfil autenticado à OpenAI', async () => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'test-key';
    process.env.OPENAI_MODEL = 'gpt-6-luna';
    jest.spyOn(db, 'query')
      .mockResolvedValueOnce([[
        { nome: 'Informática', descricao: 'Curso técnico' },
      ]])
      .mockResolvedValueOnce([[
        { nome: 'Programação', curso_nome: 'Informática', serie_min: 10, serie_max: 13, disciplina_chave: 1 },
      ]])
      .mockResolvedValueOnce([[
        { serie_classe: 13, curso_nome: 'Informática', exame_nacional: 0, defesa_final: 1 },
      ]]);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        output_text: 'O curso activo é Informática.',
        usage: { input_tokens: 30, output_tokens: 10, total_tokens: 40 },
      }),
    });

    const result = await aiService.reply({
      assistant: 'institutional',
      message: 'Que cursos existem?',
      userRole: 'aluno',
    });

    expect(result.mode).toBe('openai');
    const [, options] = global.fetch.mock.calls[0];
    const body = JSON.parse(options.body);
    expect(body.instructions).toContain('perfil de aluno');
    expect(body.instructions).toContain('Informática');
    expect(body.instructions).toContain('Programação');
    expect(body.instructions).toContain('Defesa Final');
    expect(body.store).toBe(false);
    expect(db.query).toHaveBeenCalledTimes(3);
  });

  test('envia pedidos ao endpoint Responses sem guardar a conversa', async () => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'test-key';
    process.env.OPENAI_MODEL = 'gpt-6-luna';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        output: [{
          type: 'message',
          content: [{ type: 'output_text', text: 'Resposta de teste.' }],
        }],
        usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 },
      }),
    });

    const result = await aiService.reply({
      assistant: 'general',
      message: 'Explica uma API.',
      userId: 42,
      history: [
        { role: 'user', content: 'O que é HTTP?' },
        { role: 'assistant', content: 'É um protocolo de comunicação.' },
      ],
    });

    expect(result.mode).toBe('openai');
    expect(result.reply).toBe('Resposta de teste.');
    expect(result.usage.totalTokens).toBe(20);
    expect(aiBudget.reserveBudget).toHaveBeenCalledWith(expect.any(Number), {
      assistant: 'general', userId: 42, model: 'gpt-6-luna',
    });
    expect(aiBudget.settleBudget).toHaveBeenCalledWith('reservation-test', expect.any(Number), {
      usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 }, estimated: false,
    });

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(options.method).toBe('POST');
    expect(options.headers.Authorization).toBe('Bearer test-key');
    expect(JSON.parse(options.body)).toMatchObject({
      model: 'gpt-6-luna',
      input: [
        { role: 'user', content: 'O que é HTTP?' },
        { role: 'assistant', content: 'É um protocolo de comunicação.' },
        { role: 'user', content: 'Explica uma API.' },
      ],
      max_output_tokens: 400,
      store: false,
    });
  });

  test('converte falhas HTTP da OpenAI num erro controlado', async () => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'test-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
    });

    await expect(aiService.reply({
      assistant: 'general',
      message: 'Olá',
    })).rejects.toMatchObject({ status: 502 });

    // Mesmo perante uma falha HTTP, a reserva é contabilizada conservadoramente.
    expect(aiBudget.settleBudget).toHaveBeenCalledWith(
      'reservation-test',
      expect.any(Number),
      { estimated: true }
    );
    expect(aiBudget.releaseBudget).not.toHaveBeenCalled();
  });

  test('o limite por minuto (429) responde com aviso e contabiliza a reserva', async () => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'test-key';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 429, headers: { get: () => '30' } });

    const r = await aiService.reply({ assistant: 'general', message: 'Olá' });
    expect(r.mode).toBe('limit');
    expect(aiBudget.settleBudget).toHaveBeenCalledWith('reservation-test', expect.any(Number), { estimated: true });
  });

  test('não liberta a reserva quando a OpenAI responde mas a liquidação falha', async () => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'test-key';
    process.env.OPENAI_MODEL = 'gpt-6-luna';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        output_text: 'Resposta de teste.',
        usage: { input_tokens: 20, output_tokens: 10, total_tokens: 30 },
      }),
    });
    aiBudget.settleBudget.mockRejectedValueOnce(new Error('Base de dados indisponível'));

    await expect(aiService.reply({
      assistant: 'general',
      message: 'Olá',
    })).rejects.toMatchObject({ status: 503 });

    expect(aiBudget.settleBudget).toHaveBeenCalledTimes(1);
    expect(aiBudget.releaseBudget).not.toHaveBeenCalled();
  });

  test('limita e filtra o histórico a mensagens de utilizador e assistente', () => {
    const history = aiService.normalizeHistory([
      { role: 'system', content: 'Não deve ser aceite.' },
      { role: 'user', content: '  Olá  ' },
      { role: 'assistant', content: 'Bom dia.' },
      { role: 'user', content: 'x'.repeat(5000) },
    ]);

    expect(history).toHaveLength(3);
    expect(history[0]).toEqual({ role: 'user', content: 'Olá' });
    expect(history[2].content).toHaveLength(aiService.MAX_MESSAGE_LENGTH);
    expect(aiService.normalizeHistory(Array.from({ length: 12 }, (_, i) => ({
      role: 'user',
      content: String(i),
    })))).toHaveLength(10);
  });

  test('estima custo com preços do modelo económico configurado', () => {
    expect(aiBudget.getModelPricing('gpt-6-luna')).toEqual({ input: 0.10, output: 0.50 });
    expect(aiBudget.estimateCostUsd({
      inputChars: 3000,
      outputTokens: 400,
      model: 'gpt-6-luna',
    })).toBeGreaterThan(0);
    expect(() => aiBudget.estimateCostUsd({
      inputChars: 100,
      outputTokens: 100,
      model: 'modelo-desconhecido',
    })).toThrow();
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

  test('não activa a integração sem a variável de activação e a chave', () => {
    delete process.env.OPENAI_ENABLED;
    process.env.OPENAI_API_KEY = 'test-key';
    expect(aiService.isOpenAIEnabled()).toBe(false);

    process.env.OPENAI_ENABLED = 'true';
    delete process.env.OPENAI_API_KEY;
    expect(aiService.isOpenAIEnabled()).toBe(false);
  });

  describe('ferramentas sem IA (aluno)', () => {
    const aiTools = require('../../../src/modules/ai/ai.tools');
    const aluno = { id: 4, role: 'aluno' };

    test('"as minhas notas e faltas" usa os dados do próprio aluno', async () => {
      delete process.env.OPENAI_ENABLED;
      const spy = jest.spyOn(aiTools, 'executeTool').mockResolvedValue({
        matricula: { classe: 10 },
        notas: [{ disciplina: 'Matemática', media: '14.5' }],
        media_geral: 14.5,
        faltas: { total: 3, justificadas: 1 },
      });
      const result = await aiService.reply({
        assistant: 'general', message: 'Quais são as minhas notas e faltas?', user: aluno, userId: 4, userRole: 'aluno',
      });
      expect(spy).toHaveBeenCalledWith(aluno, 'general', 'minha_situacao_academica', {});
      expect(result.reply).toContain('Matemática: 14,5');
      expect(result.reply).toContain('**3** falta(s)');
      expect(result.toolsUsed).toEqual(['minha_situacao_academica']);
    });

    test('perguntas que não são sobre o próprio aluno não consultam dados', async () => {
      delete process.env.OPENAI_ENABLED;
      const spy = jest.spyOn(aiTools, 'executeTool');
      await aiService.reply({
        assistant: 'general', message: 'Como é que os professores lançam as notas?', user: aluno, userId: 4, userRole: 'aluno',
      });
      expect(spy).not.toHaveBeenCalled();
    });

    test('com IA, as ferramentas oferecidas dependem do perfil e as instruções explicam o seu uso', async () => {
      process.env.OPENAI_ENABLED = 'true';
      process.env.OPENAI_API_KEY = 'test-key';
      process.env.OPENAI_MODEL = 'gpt-6-luna';
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ output_text: 'Olá', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }),
      });
      await aiService.reply({ assistant: 'general', message: 'Olá', user: aluno, userId: 4, userRole: 'aluno' });
      const body = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(body.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['minha_situacao_academica', 'minhas_inscricoes']));
      expect(body.tools.map((t) => t.name)).not.toContain('pauta_da_turma');
      expect(body.instructions).toContain('FERRAMENTAS:');
    });
  });

  describe('o assistente mostra a informação em vez de explicar onde está', () => {
    const aiTools = require('../../../src/modules/ai/ai.tools');
    const aluno = { id: 4, role: 'aluno' };

    test('"cita o meu horário" mostra as aulas por dia', async () => {
      delete process.env.OPENAI_ENABLED;
      jest.spyOn(aiTools, 'executeTool').mockResolvedValue({ aulas: [
        { dia: 'segunda', inicio: '07:30', fim: '09:00', disciplina: 'Matemática', sala: 'Sala 12' },
        { dia: 'terca', inicio: '07:30', fim: '09:00', disciplina: 'Programação', sala: '2' },
      ] });
      const result = await aiService.reply({ assistant: 'general', message: 'cita o meu horário', user: aluno, userId: 4, userRole: 'aluno' });
      expect(result.reply).toContain('**Segunda:** 07:30–09:00 Matemática (Sala 12)');
      expect(result.reply).toContain('**Terça:** 07:30–09:00 Programação (sala 2)');
      expect(result.toolsUsed).toEqual(['meu_horario']);
    });

    test('"quem são os meus professores" lista disciplina e professor', async () => {
      delete process.env.OPENAI_ENABLED;
      const spy = jest.spyOn(aiTools, 'executeTool').mockResolvedValue({ disciplinas: [{ disciplina: 'Física', professor: 'Paula' }] });
      const result = await aiService.reply({ assistant: 'general', message: 'Quem são os meus professores?', user: aluno, userId: 4, userRole: 'aluno' });
      expect(spy).toHaveBeenCalledWith(aluno, 'general', 'minhas_disciplinas', {});
      expect(result.reply).toContain('**Física:** Paula');
    });

    test('as instruções com ferramentas mandam mostrar a informação directamente', () => {
      const text = aiService.buildFullInstructions('general', { userRole: 'aluno', withTools: true });
      expect(text).toContain('FAZ, NÃO EXPLIQUES');
    });
  });

  describe('respostas directas e respostas sem sentido', () => {
    const aiTools = require('../../../src/modules/ai/ai.tools');
    const admin = { id: 1, role: 'admin' };

    test.each([
      ['Profissional ‑\nDesculpe‑s …\n...\n---', true],
      ['', true],
      ['Olá!', false],
      ['Resposta de teste.', false],
      ['Tem 3 faltas, das quais 1 justificada.', false],
    ])('isDegenerate(%j) = %s', (text, expected) => {
      expect(aiService.isDegenerate(text)).toBe(expected);
    });

    test('administrador: "quais são os meus professores" lista os professores do colégio, mesmo com IA, sem chamar o modelo', async () => {
      process.env.OPENAI_ENABLED = 'true';
      process.env.OPENAI_API_KEY = 'test-key';
      process.env.OPENAI_MODEL = 'gpt-6-luna';
      global.fetch = jest.fn();
      const spy = jest.spyOn(aiTools, 'executeTool').mockResolvedValue({
        linhas: [{ professor: 'Paula', disciplinas_e_turmas: 'Física (Demo 10A)' }],
      });
      const result = await aiService.reply({
        assistant: 'institutional', message: 'quais são os meus professores', user: admin, userId: 1, userRole: 'admin',
      });
      const cite = await aiService.reply({
        assistant: 'general', message: 'cite os meus professores', user: admin, userId: 1, userRole: 'admin',
      });
      expect(cite.mode).toBe('data');
      expect(result.mode).toBe('data');
      expect(result.reply).toContain('**Paula** — Física (Demo 10A)');
      expect(spy).toHaveBeenCalledWith(admin, 'institutional', 'consultar_registos', { entidade: 'professores', operacao: 'listar' });
      expect(global.fetch).not.toHaveBeenCalled();
    });

    test('texto sem sentido do modelo é substituído por um pedido para repetir', async () => {
      process.env.OPENAI_ENABLED = 'true';
      process.env.OPENAI_API_KEY = 'test-key';
      process.env.OPENAI_MODEL = 'gpt-6-luna';
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ output_text: 'Profissional ‑ Desculpe‑s … ...', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }),
      });
      const result = await aiService.reply({
        assistant: 'general', message: 'Explica-me como funciona o recurso', user: admin, userId: 1, userRole: 'admin',
      });
      expect(result.reply).toMatch(/não consegui preparar uma resposta clara/);
    });
  });
});

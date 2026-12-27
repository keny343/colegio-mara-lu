const aiExport = require('./ai.export');
const aiRouting = require('./ai.routing');
const aiAlerts = require('./ai.alerts');
const aiAlertsAuto = require('./ai.alerts.auto');
const aiDecision = require('./ai.decision');
const aiInsights = require('./ai.insights');
const aiMetrics = require('./ai.metrics');
const aiService = require('./ai.service');
const aiBudget = require('./ai.budget');
const aiAudit = require('./ai.audit');
const aiConversations = require('./ai.conversations');
const aiAccess = require('./ai.access');
const aiEngine = require('./ai.engine');
const aiMemory = require('./ai.memory');
const analyticsDb = require('../../config/analyticsDatabase');

const GENERIC_ERROR = {
  general: 'Não foi possível processar a mensagem.',
  bi: 'Não foi possível processar a mensagem.',
  institutional: 'Não foi possível consultar a informação institucional neste momento.',
};

function httpStatus(error) {
  return Number.isInteger(error.status) ? error.status : 500;
}

function publicMessage(assistant, error, status) {
  return status >= 500 ? GENERIC_ERROR[assistant] || GENERIC_ERROR.general : error.message;
}

function validateMessage(body) {
  const message = aiService.normalizeMessage(body && body.message);
  if (!message) {
    const error = new Error('Escreva uma mensagem.');
    error.status = 400;
    throw error;
  }
  if (message.length > aiService.MAX_MESSAGE_LENGTH) {
    const error = new Error(`A mensagem não pode ultrapassar ${aiService.MAX_MESSAGE_LENGTH} caracteres.`);
    error.status = 413;
    throw error;
  }
  return message;
}

async function runAssistant({ assistant, message, history, user, context }) {
  if (assistant === 'institutional') {
    return require('./ai.institutional.agent').reply({
      message,
      history,
      userRole: user.role,
      userId: user.id,
      context,
      user,
    });
  }
  return aiService.reply({
    assistant,
    message,
    history,
    userRole: user.role,
    userId: user.id,
    context,
    user,
  });
}

/**
 * Comandos de memória ("lembra-te que…", "o que perguntei?") são tratados sem
 * chamar o modelo. Caso contrário, actualiza o estado da conversa e prepara o
 * contexto de memória (estado, temas anteriores, notas do utilizador).
 */
async function runWithMemory({ assistant, message, history, user, conversationId }) {
  const command = aiMemory.classifyCommand(message);
  if (command) {
    const previousQuestions = command.type === 'recall'
      ? (await aiMemory.listUserQuestions(conversationId)).slice(0, -1)
      : [];
    const handled = await aiMemory.handleCommand({
      userId: user.id,
      assistant,
      message,
      previousQuestions,
    });
    if (handled) return { assistant: aiService.ASSISTANTS[assistant], ...handled };
  }

  const state = aiMemory.mergeState(
    await aiMemory.loadState(conversationId),
    aiMemory.extractEntities(message)
  );
  await aiMemory.saveState(conversationId, state);
  const [earlierTopics, memories] = await Promise.all([
    aiMemory.loadEarlierTopics(conversationId, aiConversations.HISTORY_LIMIT),
    aiMemory.listAllMemories(user.id),
  ]);

  const result = await runAssistant({
    assistant,
    message,
    history,
    user,
    context: { state, earlierTopics, memories },
  });

  // O BI regista o último indicador para seguimentos em conversas longas.
  // Também guarda a sugestão feita no fim da resposta: um "sim" executa-a.
  const novoEstado = { ...state };
  let mudou = false;
  if (result && result.metric && result.metric.id && result.metric.id !== state.metric) { novoEstado.metric = result.metric.id; mudou = true; }
  if (result && Object.prototype.hasOwnProperty.call(result, 'suggestion') && (result.suggestion || null) !== (state.sugestao || null)) {
    novoEstado.sugestao = result.suggestion || null;
    mudou = true;
  }
  if (mudou) await aiMemory.saveState(conversationId, novoEstado);
  // Integração: indica outro assistente quando a pergunta é da área dele.
  const suggestion = aiRouting.suggestFor(assistant, message, user, result);
  if (suggestion && result && typeof result.reply === 'string') {
    result.reply = `${result.reply}\n\n${suggestion.text}`;
    result.suggestedAssistant = suggestion.assistant;
  }
  return result;
}

function toPublicResult(result, user) {
  const { costUsd, reservedUsd, usage, ...rest } = result;
  if (user.role !== 'admin') {
    const { model, query, toolsUsed, ...safe } = rest;
    return safe;
  }
  return { ...rest, usage: usage || null, costUsd: costUsd ?? null };
}

async function sendMessage(req, res) {
  const started = Date.now();
  const assistant = req.params.assistant;
  let conversationId = null;

  try {
    aiAccess.assertAssistantAccess(req.user, assistant);
    const message = validateMessage(req.body);

    conversationId = await aiConversations.ensureOwnedConversation(
      req.user.id,
      assistant,
      (req.body && req.body.conversationId) || null,
      message
    );

    const history = await aiConversations.loadHistory(conversationId);
    await aiConversations.appendMessage({
      conversationId,
      role: 'user',
      content: message,
      status: 'sent',
    });

    const result = await runWithMemory({
      assistant,
      message,
      history,
      user: req.user,
      conversationId,
    });

    const messageId = await aiConversations.appendMessage({
      conversationId,
      role: 'assistant',
      content: result.reply,
      mode: result.mode,
      status: 'completed',
      meta: result.visuals
        ? {
            hasVisuals: true,
            metricId: result.metric?.id || null,
            visuals: result.visuals,
          }
        : result.query
          ? { hasQuery: true }
          : result.toolsUsed && result.toolsUsed.length
            ? { tools: result.toolsUsed }
            : null,
    });

    await aiAudit.logRequest({
      requestId: req.requestId || null,
      userId: req.user.id,
      userRole: req.user.role,
      assistant,
      status: 'completed',
      mode: result.mode,
      model: result.model || null,
      durationMs: Date.now() - started,
      inputTokens: result.usage?.inputTokens ?? null,
      outputTokens: result.usage?.outputTokens ?? null,
      costUsd: result.costUsd ?? null,
      reservedUsd: result.reservedUsd ?? null,
      analyticsUsed: Boolean(result.visuals || result.metric || result.query || (result.toolsUsed && result.toolsUsed.length)),
    });

    return res.json({
      success: true,
      data: {
        ...toPublicResult(result, req.user),
        conversationId,
        messageId,
      },
      requestId: req.requestId || null,
    });
  } catch (error) {
    const status = httpStatus(error);

    if (conversationId) {
      try {
        await aiConversations.appendMessage({
          conversationId,
          role: 'assistant',
          content: publicMessage(assistant, error, status),
          mode: 'error',
          status: 'error',
        });
      } catch (_) {
        // A falha ao persistir a mensagem de erro não substitui o erro original.
      }
    }

    await aiAudit.logRequest({
      requestId: req.requestId || null,
      userId: req.user?.id || null,
      userRole: req.user?.role || null,
      assistant,
      status: 'error',
      durationMs: Date.now() - started,
      errorCode: error.code || `HTTP_${status}`,
      analyticsUsed: assistant !== 'general',
    });

    if (status >= 500) {
      console.error(`[AI ${assistant}] Falha ao processar mensagem:`, error.code || error.message);
    }

    return res.status(status).json({
      success: false,
      message: publicMessage(assistant, error, status),
      code: error.code === 'AI_MIGRATION_PENDING' ? error.code : undefined,
      requestId: req.requestId || null,
      conversationId,
    });
  }
}


// Diagnóstico seguro da ligação analítica. Nunca devolve credenciais,
// endereço do servidor ou dados pessoais; apenas estado e metadados técnicos.
async function getBiDiagnostics(req, res) {
  const checkedAt = new Date().toISOString();
  const checks = {
    configuration: { status: 'error', code: null, message: null },
    connection: { status: 'skipped' },
    database: { status: 'skipped' },
    readPermissions: { status: 'skipped', tables: [] },
  };

  const configError = analyticsDb.configurationError();
  if (configError) {
    checks.configuration.code = configError;
    checks.configuration.message = configError === 'ANALYTICS_DB_NOT_CONFIGURED'
      ? 'Faltam variáveis DB_ANALYTICS_* obrigatórias.'
      : configError === 'ANALYTICS_TLS_CA_REQUIRED'
        ? 'Falta o certificado CA do Aiven em DB_ANALYTICS_SSL_CA.'
        : configError === 'ANALYTICS_FORBIDDEN_USER'
          ? 'A conta configurada não é colegio_bi.'
          : 'A configuração da ligação analítica é inválida.';
    return res.status(503).json({
      success: true,
      data: { status: 'degraded', checkedAt, databaseExpected: 'defaultdb', userExpected: 'colegio_bi', checks },
    });
  }

  checks.configuration = { status: 'ok', userExpected: 'colegio_bi' };

  try {
    const [[connection]] = await analyticsDb.query({ sql: 'SELECT 1 AS connected', timeout: 10000 });
    checks.connection = { status: Number(connection?.connected) === 1 ? 'ok' : 'error' };

    const [[database]] = await analyticsDb.query({ sql: 'SELECT DATABASE() AS databaseName, CURRENT_USER() AS databaseUser', timeout: 10000 });
    checks.database = {
      status: database?.databaseName === 'defaultdb' ? 'ok' : 'error',
      name: database?.databaseName || null,
      account: String(database?.databaseUser || '').split('@')[0],
    };

    if (database?.databaseName !== 'defaultdb') {
      throw Object.assign(new Error('Base de dados inesperada.'), { code: 'ANALYTICS_WRONG_DATABASE' });
    }

    const requiredTables = ['alunos', 'usuarios', 'cursos', 'disciplinas', 'turmas', 'matriculas', 'inscricoes', 'notas', 'faltas'];
    const tableResults = [];
    for (const table of requiredTables) {
      try {
        // Consulta directa: INFORMATION_SCHEMA pode ocultar tabelas sem privilégios
        // SELECT, o que confundiria falta de permissão com tabela inexistente.
        await analyticsDb.query({ sql: 'SELECT 1 FROM \`' + table + '\` LIMIT 0', timeout: 10000 });
        tableResults.push({ table, status: 'readable' });
      } catch (error) {
        const denied = error.errno === 1142 || error.errno === 1143 || error.code === 'ER_TABLEACCESS_DENIED_ERROR';
        const missing = error.errno === 1146 || error.code === 'ER_NO_SUCH_TABLE';
        tableResults.push({
          table,
          status: denied ? 'denied' : missing ? 'missing' : 'error',
          code: error.code || 'QUERY_FAILED',
        });
      }
    }
    const allReadable = tableResults.every((item) => item.status === 'readable');
    checks.readPermissions = {
      status: allReadable ? 'ok' : 'warning',
      tables: tableResults,
    };
    const healthy = checks.connection.status === 'ok' && checks.database.status === 'ok' && allReadable;
    return res.status(healthy ? 200 : 503).json({
      success: true,
      data: {
        status: healthy ? 'ok' : 'degraded',
        checkedAt,
        databaseExpected: 'defaultdb',
        userExpected: 'colegio_bi',
        checks,
      },
    });
  } catch (error) {
    const code = error.code || 'ANALYTICS_CONNECTION_FAILED';
    if (checks.connection.status === 'skipped') {
      checks.connection = { status: 'error', code };
    } else {
      checks.connection = { ...checks.connection, status: checks.connection.status === 'ok' ? 'ok' : 'error' };
    }
    return res.status(503).json({
      success: true,
      data: {
        status: 'degraded',
        checkedAt,
        databaseExpected: 'defaultdb',
        userExpected: 'colegio_bi',
        checks,
        error: { code },
      },
    });
  }
}

async function getUsage(req, res) {
  try {
    const usage = await aiBudget.getBudgetStatus();
    const [ledger, audit] = await Promise.all([
      aiBudget.getUsageByAssistant(),
      aiAudit.getAssistantUsageSummary(),
    ]);

    const byName = new Map();
    for (const row of audit) byName.set(row.assistant, { ...row });
    for (const row of ledger) {
      const current = byName.get(row.assistant) || { assistant: row.assistant };
      byName.set(row.assistant, {
        ...current,
        spentUsd: row.spentUsd,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        expiredCharged: row.expiredCharged,
        pendingReservations: row.pending,
      });
    }
    const byAssistant = Array.from(byName.values()).sort((a, b) => (b.spentUsd || 0) - (a.spentUsd || 0));

    return res.json({
      success: true,
      data: {
        ...usage,
        byAssistant,
        topConsumer: byAssistant.length && byAssistant[0].spentUsd > 0 ? byAssistant[0].assistant : null,
      },
    });
  } catch (error) {
    console.error('[AI] Falha ao consultar orçamento:', error.code || error.message);
    return res.status(503).json({
      success: false,
      message: 'Não foi possível consultar o orçamento de IA.',
    });
  }
}

// Estado do motor de IA (apenas administradores). Nunca devolve segredos:
// só indica se a chave existe. Com ?probe=1, confirma junto da OpenAI que a
// chave é aceite e que o modelo existe, sem consumir tokens.
async function getEngineDiagnostics(req, res) {
  const probe = req.query?.probe === '1' || req.query?.probe === 'true';
  try {
    const engine = await aiEngine.getStatus({ probe });
    const healthy = engine.mode === 'openai' &&
      engine.modelPriced &&
      (!probe || engine.provider.status === 'ok');
    return res.status(healthy || engine.mode === 'mock' ? 200 : 503).json({
      success: true,
      data: {
        status: engine.mode === 'mock' ? 'mock' : healthy ? 'ok' : 'degraded',
        checkedAt: new Date().toISOString(),
        engine,
      },
    });
  } catch (error) {
    console.error('[AI] Falha no diagnóstico do motor:', error.code || error.message);
    return res.status(503).json({
      success: false,
      message: 'Não foi possível verificar o motor de IA.',
    });
  }
}

function conversationHandler(action, fallback, okStatus = 200) {
  return async (req, res) => {
    try {
      const data = await action(req);
      return res
        .status(okStatus)
        .json(data === undefined ? { success: true } : { success: true, data });
    } catch (error) {
      const status = httpStatus(error);
      return res.status(status).json({
        success: false,
        message: status >= 500 ? fallback : error.message,
        code: error.code === 'AI_MIGRATION_PENDING' ? error.code : undefined,
      });
    }
  };
}

const listConversations = conversationHandler(
  (req) => aiConversations.listConversations(req.user.id, req.params.assistant),
  'Não foi possível listar as conversas.'
);

const getConversation = conversationHandler(
  (req) => aiConversations.getConversation(req.user, req.params.conversationId),
  'Não foi possível obter a conversa.'
);

const createConversation = conversationHandler(
  (req) =>
    aiConversations.createConversation(
      req.user.id,
      req.params.assistant,
      (req.body && req.body.title) || 'Nova conversa'
    ),
  'Não foi possível criar a conversa.',
  201
);

const listMemories = conversationHandler(
  (req) => aiMemory.listMemories(req.user.id, req.params.assistant),
  'Não foi possível consultar a memória do assistente.'
);

const deleteMemory = conversationHandler(
  async (req) => {
    const removed = await aiMemory.deleteMemory(req.user.id, req.params.assistant, req.params.memoryId);
    if (!removed) {
      const error = new Error('Nota não encontrada.');
      error.status = 404;
      throw error;
    }
  },
  'Não foi possível apagar a nota.'
);

const clearMemories = conversationHandler(
  async (req) => {
    await aiMemory.clearMemories(req.user.id, req.params.assistant);
  },
  'Não foi possível apagar a memória do assistente.'
);

const deleteConversation = conversationHandler(
  async (req) => {
    await aiConversations.deleteConversation(req.user, req.params.conversationId);
  },
  'Não foi possível eliminar a conversa.'
);

// Alertas com confirmação: primeiro a pré-visualização, depois o envio.
async function previewAlerts(req, res) {
  try {
    return res.json({ success: true, data: await aiAlerts.preview() });
  } catch (error) {
    console.error('[AI alerts] Pré-visualização falhou:', error.code || error.message);
    return res.status(500).json({ success: false, message: 'Não foi possível preparar os alertas.' });
  }
}

async function sendAlerts(req, res) {
  if (!req.body || req.body.confirmar !== true) {
    return res.status(400).json({ success: false, message: 'Confirme o envio dos alertas.' });
  }
  try {
    return res.json({ success: true, data: await aiAlerts.send(req.user) });
  } catch (error) {
    console.error('[AI alerts] Envio falhou:', error.code || error.message);
    return res.status(500).json({ success: false, message: 'Não foi possível enviar os alertas.' });
  }
}

// Painel da direcção: indicadores principais, calculados no servidor, sem IA.
async function getPainelDireccao(req, res) {
  try {
    const filtros = aiDecision.lerFiltros(req.query || {});
    const metas = await aiDecision.obterMetas();
    const payload = await aiMetrics.runMetric('painel_direccao', 'painel da direcção', { filtros, metas });
    payload.insights = aiInsights.buildInsights(payload);
    return res.json({
      success: true,
      data: {
        metric: payload.metric,
        generatedAt: payload.generatedAt,
        cards: payload.cards,
        chart: payload.chart,
        table: payload.table,
        insights: payload.insights,
        insufficientData: payload.insufficientData,
        filtros: { ...filtros, ...(payload.extra && payload.extra.filtros) },
        evolucao: payload.extra ? payload.extra.evolucao : null,
        riscoAlto: payload.extra ? payload.extra.riscoAlto : [],
      },
    });
  } catch (error) {
    const status = error.code === 'ANALYTICS_DB_NOT_CONFIGURED' ? 503 : 500;
    if (status === 500) console.error('[AI bi] Painel da direcção falhou:', error.code || error.message);
    return res.status(status).json({ success: false, message: 'Não foi possível calcular o painel neste momento.' });
  }
}

// Alunos de uma turma com o índice de risco (clique na turma do painel).
async function getTurmaAlunos(req, res) {
  const turmaId = Number.parseInt(req.params.turmaId, 10);
  if (!Number.isInteger(turmaId) || turmaId < 1) return res.status(400).json({ success: false, message: 'Turma inválida.' });
  try {
    const payload = await aiMetrics.runMetric('indice_risco', 'índice de risco', {});
    const alunos = (payload.extra && payload.extra.todos) || [];
    const daTurma = alunos.filter((a) => Number(a.turma_id) === turmaId);
    return res.json({ success: true, data: { turma: daTurma[0] ? daTurma[0].turma : null, alunos: daTurma } });
  } catch (error) {
    const status = error.code === 'ANALYTICS_DB_NOT_CONFIGURED' ? 503 : 500;
    if (status === 500) console.error('[AI bi] Alunos da turma falharam:', error.code || error.message);
    return res.status(status).json({ success: false, message: 'Não foi possível obter os alunos da turma neste momento.' });
  }
}

async function getMetas(req, res) {
  try {
    return res.json({ success: true, data: await aiDecision.obterMetas() });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Não foi possível obter as metas.' });
  }
}

async function updateMetas(req, res) {
  try {
    const metas = await aiDecision.guardarMetas((req.body || {}).metas, req.user.id);
    return res.json({ success: true, data: metas });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ success: false, message: error.message });
    console.error('[AI bi] Metas não guardadas:', error.code || error.message);
    return res.status(500).json({ success: false, message: 'Não foi possível guardar as metas.' });
  }
}

async function getSeguimento(req, res) {
  try {
    return res.json({ success: true, data: await aiAlerts.seguimento() });
  } catch (error) {
    console.error('[AI bi] Seguimento falhou:', error.code || error.message);
    return res.status(500).json({ success: false, message: 'Não foi possível medir o seguimento das decisões.' });
  }
}

// Análise de dados avançada: estatística, diagnóstico, previsão, modelo analítico,
// simulação de cenários e impacto das decisões.
const ANALISES = Object.freeze({
  estatistica: 'estatistica_descritiva',
  diagnostico: 'diagnostico_desempenho',
  previsao: 'previsao_risco',
  modelo: 'modelo_analitico',
});

function respostaAnalise(payload) {
  return {
    metric: payload.metric,
    generatedAt: payload.generatedAt,
    cards: payload.cards,
    chart: payload.chart,
    table: payload.table,
    insufficientData: payload.insufficientData,
    extra: payload.extra,
  };
}

function erroAnalise(res, error, oque) {
  const status = error.status === 400 ? 400 : error.code === 'ANALYTICS_DB_NOT_CONFIGURED' ? 503 : 500;
  if (status === 500) console.error(`[AI bi] ${oque} falhou:`, error.code || error.message);
  return res.status(status).json({ success: false, message: status === 400 ? error.message : `Não foi possível calcular ${oque} neste momento.` });
}

async function getAnalise(req, res) {
  const id = ANALISES[req.params.tipo];
  if (!id) return res.status(404).json({ success: false, message: 'Análise desconhecida.' });
  const { classe } = aiDecision.lerFiltros(req.query || {});
  try {
    const payload = await aiMetrics.runMetric(id, '', { classe });
    return res.json({ success: true, data: respostaAnalise(payload) });
  } catch (error) {
    return erroAnalise(res, error, 'a análise');
  }
}

async function postCenario(req, res) {
  const body = req.body || {};
  const cenario = {
    tipo: String(body.tipo || ''),
    max_negativas: body.max_negativas,
    disciplina: body.disciplina ? String(body.disciplina).slice(0, 100) : undefined,
    turma_id: body.turma_id,
    valores: body.valores,
    percentagem: body.percentagem,
  };
  const { classe } = aiDecision.lerFiltros(body);
  try {
    const payload = await aiMetrics.runMetric('simulacao_cenario', '', { cenario, classe });
    return res.json({ success: true, data: respostaAnalise(payload) });
  } catch (error) {
    return erroAnalise(res, error, 'o cenário');
  }
}

async function getImpacto(req, res) {
  try {
    return res.json({ success: true, data: await require('./ai.impacto').impactoDecisoes() });
  } catch (error) {
    return erroAnalise(res, error, 'o impacto das decisões');
  }
}

// Monitorização automática: estado e verificação manual imediata.
async function getMonitorizacao(req, res) {
  try {
    return res.json({ success: true, data: await aiAlertsAuto.estado() });
  } catch (error) {
    console.error('[AI auto] Estado falhou:', error.code || error.message);
    return res.status(500).json({ success: false, message: 'Não foi possível ler o estado da monitorização.' });
  }
}

async function verificarMonitorizacao(req, res) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Só o administrador pode iniciar a verificação.' });
  }
  try {
    const resultado = await aiAlertsAuto.verificar({ forcar: true });
    return res.json({ success: true, data: { ...resultado, ...(await aiAlertsAuto.estado()) } });
  } catch (error) {
    const status = error.code === 'ANALYTICS_DB_NOT_CONFIGURED' ? 503 : 500;
    console.error('[AI auto] Verificação manual falhou:', error.code || error.message);
    return res.status(status).json({ success: false, message: 'Não foi possível fazer a verificação agora.' });
  }
}

// Exporta uma resposta do BI (Excel ou PDF) a partir do que ficou guardado.
async function exportBiMessage(req, res) {
  const format = aiExport.FORMATS[String(req.query.format || '').toLowerCase()];
  if (!format) {
    return res.status(400).json({ success: false, message: 'Formato inválido. Use xlsx ou pdf.' });
  }
  try {
    const message = await aiConversations.getOwnedAssistantMessage(req.user.id, 'bi', req.params.messageId);
    const report = aiExport.buildReport(message, req.user);
    const buffer = await format.build(report);
    const extension = String(req.query.format).toLowerCase();
    res.setHeader('Content-Type', format.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${report.fileName}.${extension}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buffer);
  } catch (error) {
    const status = error.status === 404 || error.status === 422 ? error.status : 500;
    if (status === 500) console.error('[AI bi] Falha ao exportar:', error.code || error.message);
    return res.status(status).json({
      success: false,
      message: status === 404
        ? 'Resposta não encontrada.'
        : status === 422
          ? error.message
          : 'Não foi possível preparar o ficheiro.',
    });
  }
}

module.exports = {
  getMonitorizacao,
  verificarMonitorizacao,
  previewAlerts,
  sendAlerts,
  getPainelDireccao,
  getTurmaAlunos,
  getMetas,
  updateMetas,
  getSeguimento,
  getAnalise,
  postCenario,
  getImpacto,
  exportBiMessage,
  sendMessage,
  getUsage,
  getBiDiagnostics,
  getEngineDiagnostics,
  listConversations,
  listMemories,
  deleteMemory,
  clearMemories,
  getConversation,
  createConversation,
  deleteConversation,
};
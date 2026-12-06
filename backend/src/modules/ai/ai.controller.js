const aiService = require('./ai.service');
const aiBudget = require('./ai.budget');
const aiAudit = require('./ai.audit');
const aiConversations = require('./ai.conversations');
const aiAccess = require('./ai.access');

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

// Valida a mensagem antes de criar conversas ou gravar o que quer que seja.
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

async function runAssistant({ assistant, message, history, user }) {
  if (assistant === 'institutional') {
    // Carregamento tardio: o agente depende de ai.service.
    return require('./ai.institutional.agent').reply({ message, history, userId: user.id });
  }
  return aiService.reply({
    assistant,
    message,
    history,
    userRole: user.role,
    userId: user.id,
  });
}

// Os valores de custo e tokens só são devolvidos a administradores.
function toPublicResult(result, user) {
  const { costUsd, reservedUsd, usage, ...rest } = result;
  if (user.role !== 'admin') {
    const { model, query, ...safe } = rest;
    return safe;
  }
  return { ...rest, usage: usage || null, costUsd: costUsd ?? null };
}

async function sendMessage(req, res) {
  const started = Date.now();
  const assistant = req.params.assistant;
  let conversationId = null;

  try {
    // Defesa em profundidade: o middleware já validou o perfil.
    aiAccess.assertAssistantAccess(req.user, assistant);
    const message = validateMessage(req.body);

    conversationId = await aiConversations.ensureOwnedConversation(
      req.user.id,
      assistant,
      (req.body && req.body.conversationId) || null,
      message
    );

    // O histórico vem da base de dados (nunca do browser) e é lido antes de
    // gravar a nova pergunta, para não a duplicar no contexto.
    const history = await aiConversations.loadHistory(conversationId);

    await aiConversations.appendMessage({
      conversationId,
      role: 'user',
      content: message,
      status: 'sent',
    });

    const result = await runAssistant({ assistant, message, history, user: req.user });

    await aiConversations.appendMessage({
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
      analyticsUsed: Boolean(result.visuals || result.metric || result.query),
    });

    return res.json({
      success: true,
      data: {
        ...toPublicResult(result, req.user),
        conversationId,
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
        // Ignora falhas de persistência do erro.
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
        // O ledger é a fonte autoritativa do custo acumulado.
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

// A autorização considera o assistente a que a conversa pertence.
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

const deleteConversation = conversationHandler(
  async (req) => {
    await aiConversations.deleteConversation(req.user, req.params.conversationId);
  },
  'Não foi possível eliminar a conversa.'
);

module.exports = {
  sendMessage,
  getUsage,
  listConversations,
  getConversation,
  createConversation,
  deleteConversation,
};
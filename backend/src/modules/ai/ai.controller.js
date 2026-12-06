const aiService = require('./ai.service');
const aiBudget = require('./ai.budget');
const aiAudit = require('./ai.audit');
const aiConversations = require('./ai.conversations');

async function sendMessage(req, res) {
  const started = Date.now();
  const assistant = req.params.assistant;
  let conversationId = req.body && req.body.conversationId;

  try {
    if (req.user?.id && conversationId !== undefined && conversationId !== null && conversationId !== '') {
      conversationId = await aiConversations.ensureOwnedConversation(
        req.user.id,
        assistant,
        conversationId,
        req.body && req.body.message
      );
    } else if (req.user?.id) {
      conversationId = await aiConversations.ensureOwnedConversation(
        req.user.id,
        assistant,
        null,
        req.body && req.body.message
      );
    }

    if (req.user?.id && conversationId) {
      await aiConversations.appendMessage({
        conversationId,
        role: 'user',
        content: req.body && req.body.message,
        status: 'sent',
      });
    }

    const result = await aiService.reply({
      assistant,
      message: req.body && req.body.message,
      history: req.body && req.body.history,
      userRole: req.user && req.user.role,
    });

    if (req.user?.id && conversationId) {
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
          : null,
      });
    }

    await aiAudit.logRequest({
      requestId: req.requestId || null,
      userId: req.user?.id || null,
      userRole: req.user?.role || null,
      assistant,
      status: 'completed',
      mode: result.mode,
      durationMs: Date.now() - started,
      inputTokens: result.usage?.inputTokens || null,
      outputTokens: result.usage?.outputTokens || null,
      analyticsUsed: Boolean(result.visuals || result.metric || result.query),
    });

    return res.json({
      success: true,
      data: {
        ...result,
        conversationId: conversationId || null,
      },
      requestId: req.requestId || null,
    });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;

    if (req.user?.id && conversationId) {
      try {
        await aiConversations.appendMessage({
          conversationId,
          role: 'assistant',
          content: status >= 500
            ? 'Não foi possível processar a mensagem.'
            : error.message,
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
    });

    if (status >= 500) {
      console.error('[AI] Falha ao processar mensagem:', error.message);
    }

    return res.status(status).json({
      success: false,
      message: status >= 500 ? 'Não foi possível processar a mensagem.' : error.message,
      requestId: req.requestId || null,
      conversationId: conversationId || null,
    });
  }
}

async function getUsage(req, res) {
  try {
    const usage = await aiBudget.getBudgetStatus();
    const byAssistant = await aiAudit.getAssistantUsageSummary();
    return res.json({
      success: true,
      data: {
        ...usage,
        byAssistant,
      },
    });
  } catch (error) {
    console.error('[AI] Falha ao consultar orçamento:', error.message);
    return res.status(503).json({
      success: false,
      message: 'Não foi possível consultar o orçamento de IA.',
    });
  }
}

async function listConversations(req, res) {
  try {
    const assistant = req.params.assistant;
    const items = await aiConversations.listConversations(req.user.id, assistant);
    return res.json({ success: true, data: items });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    return res.status(status).json({
      success: false,
      message: status >= 500 ? 'Não foi possível listar as conversas.' : error.message,
    });
  }
}

async function getConversation(req, res) {
  try {
    const conversation = await aiConversations.getConversation(
      req.user.id,
      req.params.conversationId
    );
    return res.json({ success: true, data: conversation });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    return res.status(status).json({
      success: false,
      message: status >= 500 ? 'Não foi possível obter a conversa.' : error.message,
    });
  }
}

async function createConversation(req, res) {
  try {
    const assistant = req.params.assistant;
    const created = await aiConversations.createConversation(
      req.user.id,
      assistant,
      req.body?.title || 'Nova conversa'
    );
    return res.status(201).json({ success: true, data: created });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    return res.status(status).json({
      success: false,
      message: status >= 500 ? 'Não foi possível criar a conversa.' : error.message,
    });
  }
}

async function deleteConversation(req, res) {
  try {
    await aiConversations.deleteConversation(req.user.id, req.params.conversationId);
    return res.json({ success: true });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    return res.status(status).json({
      success: false,
      message: status >= 500 ? 'Não foi possível eliminar a conversa.' : error.message,
    });
  }
}

module.exports = {
  sendMessage,
  getUsage,
  listConversations,
  getConversation,
  createConversation,
  deleteConversation,
};

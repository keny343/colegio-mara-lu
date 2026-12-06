const institutionalAgent = require('./ai.institutional.agent');
const aiAudit = require('./ai.audit');
const aiConversations = require('./ai.conversations');

async function sendInstitutionalMessage(req, res) {
  const started = Date.now();
  const assistant = 'institutional';
  let conversationId = req.body && req.body.conversationId;

  try {
    if (req.user?.id) {
      conversationId = await aiConversations.ensureOwnedConversation(
        req.user.id,
        assistant,
        conversationId || null,
        req.body && req.body.message
      );
      await aiConversations.appendMessage({
        conversationId,
        role: 'user',
        content: req.body && req.body.message,
        status: 'sent',
      });
    }

    const result = await institutionalAgent.reply({
      message: req.body && req.body.message,
      history: req.body && req.body.history,
    });

    if (req.user?.id && conversationId) {
      await aiConversations.appendMessage({
        conversationId,
        role: 'assistant',
        content: result.reply,
        mode: result.mode,
        status: 'completed',
        meta: result.query ? { hasQuery: true } : null,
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
      analyticsUsed: Boolean(result.query || result.mode === 'openai'),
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
            ? 'Não foi possível consultar a informação institucional neste momento.'
            : error.message,
          mode: 'error',
          status: 'error',
        });
      } catch (_) {
        // Ignora falhas de persistência.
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
      analyticsUsed: true,
    });

    if (status >= 500) {
      console.error('[AI institutional] Falha ao consultar a base de dados:', error.message);
    }
    return res.status(status).json({
      success: false,
      message: status >= 500
        ? 'Não foi possível consultar a informação institucional neste momento.'
        : error.message,
      requestId: req.requestId || null,
      conversationId: conversationId || null,
    });
  }
}

module.exports = { sendInstitutionalMessage };

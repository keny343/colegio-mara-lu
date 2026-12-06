const aiService = require('./ai.service');
const aiBudget = require('./ai.budget');

async function sendMessage(req, res) {
  try {
    const result = await aiService.reply({
      assistant: req.params.assistant,
      message: req.body && req.body.message,
      history: req.body && req.body.history,
      userRole: req.user && req.user.role,
    });

    return res.json({
      success: true,
      data: result,
      requestId: req.requestId || null,
    });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;

    if (status >= 500) {
      console.error('[AI] Falha ao processar mensagem:', error.message);
    }

    return res.status(status).json({
      success: false,
      message: status >= 500 ? 'Não foi possível processar a mensagem.' : error.message,
      requestId: req.requestId || null,
    });
  }
}

async function getUsage(req, res) {
  try {
    const usage = await aiBudget.getBudgetStatus();
    return res.json({ success: true, data: usage });
  } catch (error) {
    console.error('[AI] Falha ao consultar orçamento:', error.message);
    return res.status(503).json({
      success: false,
      message: 'Não foi possível consultar o orçamento de IA.',
    });
  }
}

module.exports = {
  sendMessage,
  getUsage,
};

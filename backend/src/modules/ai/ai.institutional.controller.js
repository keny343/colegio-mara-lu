const institutionalAgent = require('./ai.institutional.agent');

async function sendInstitutionalMessage(req, res) {
  try {
    const result = await institutionalAgent.reply({
      message: req.body && req.body.message,
      history: req.body && req.body.history,
    });
    return res.json({
      success: true,
      data: result,
      requestId: req.requestId || null,
    });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) {
      console.error('[AI institutional] Falha ao consultar a base de dados:', error.message);
    }
    return res.status(status).json({
      success: false,
      message: status >= 500
        ? 'Não foi possível consultar a informação institucional neste momento.'
        : error.message,
      requestId: req.requestId || null,
    });
  }
}

module.exports = { sendInstitutionalMessage };

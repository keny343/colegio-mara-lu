const aiService = require('./ai.service');
const { sendMessage } = require('./ai.controller');

// API de compatibilidade para módulos antigos que ainda chamem institutionalAgent.reply.
// O fluxo principal é executado pelo controlador partilhado, que trata histórico,
// permissões, orçamento e auditoria.
function reply({ message, history, userRole = 'admin', userId = null }) {
  return aiService.reply({
    assistant: 'institutional',
    message,
    history,
    userRole,
    userId,
  });
}

function sendInstitutionalMessage(req, res) {
  req.params.assistant = 'institutional';
  return sendMessage(req, res);
}

module.exports = { reply, sendInstitutionalMessage };
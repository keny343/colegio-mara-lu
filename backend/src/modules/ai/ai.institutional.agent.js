const { sendMessage } = require('./ai.controller');

// Mantido por compatibilidade: o Assistente Institucional usa o mesmo fluxo
// partilhado (permissões, histórico do servidor, orçamento e auditoria).
function sendInstitutionalMessage(req, res) {
  req.params.assistant = 'institutional';
  return sendMessage(req, res);
}

module.exports = { sendInstitutionalMessage };
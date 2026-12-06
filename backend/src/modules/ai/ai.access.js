const { authMiddleware } = require('../../middleware/auth');

// Matriz central de permissões dos assistentes.
// O Assistente Geral serve todos os perfis autenticados; Institucional e BI são
// exclusivamente administrativos. A verificação é sempre feita no backend.
const ASSISTANT_ACCESS = Object.freeze({
  general: Object.freeze(['aluno', 'professor', 'coordenador', 'admin']),
  institutional: Object.freeze(['admin']),
  bi: Object.freeze(['admin']),
});

function isKnownAssistant(assistant) {
  return Object.prototype.hasOwnProperty.call(ASSISTANT_ACCESS, assistant);
}

function canUseAssistant(role, assistant) {
  return isKnownAssistant(assistant) && ASSISTANT_ACCESS[assistant].includes(role);
}

function accessError(assistant) {
  const error = new Error(
    isKnownAssistant(assistant)
      ? 'Acesso restrito a administradores.'
      : 'Assistente não suportado.'
  );
  error.status = isKnownAssistant(assistant) ? 403 : 404;
  return error;
}

function assertAssistantAccess(user, assistant) {
  if (!isKnownAssistant(assistant)) throw accessError(assistant);
  if (!user || !canUseAssistant(user.role, assistant)) throw accessError(assistant);
}

// Middleware: autentica e valida o perfil para o assistente indicado.
// `assistantName` pode ser fixo ou, se omitido, lido de req.params.assistant.
function requireAssistant(assistantName) {
  return (req, res, next) => {
    const name = assistantName || req.params.assistant;
    if (!isKnownAssistant(name)) {
      return res.status(404).json({ success: false, message: 'Assistente não suportado.' });
    }
    return authMiddleware(req, res, () => {
      if (!canUseAssistant(req.user.role, name)) {
        return res.status(403).json({ success: false, message: 'Acesso restrito a administradores.' });
      }
      req.params.assistant = name;
      return next();
    });
  };
}

module.exports = {
  ASSISTANT_ACCESS,
  isKnownAssistant,
  canUseAssistant,
  assertAssistantAccess,
  requireAssistant,
};
const { sendInstitutionalMessage } = require('./ai.institutional.agent');

// Compatibilidade para imports antigos. Toda a lógica de autorização, histórico,
// orçamento e auditoria é delegada ao controlador partilhado.
module.exports = { sendInstitutionalMessage };

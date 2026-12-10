const express = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { authMiddleware, adminMiddleware } = require('../../middleware/auth');
const { requireAssistant } = require('./ai.access');
const {
  sendMessage,
  getUsage,
  listConversations,
  getConversation,
  createConversation,
  deleteConversation,
  getBiDiagnostics,
} = require('./ai.controller');

const router = express.Router();

// Limite dedicado para conter abuso e consumo inesperado da API de IA.
// O limitador global da API continua também activo.
const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (req, res) => {
    return res.status(429).json({
      success: false,
      message: 'Atingiu o limite de mensagens aos assistentes. Tente novamente mais tarde.',
      requestId: req.requestId || null,
    });
  },
});

// Diagnóstico da ligação analítica BI: apenas administradores.
router.get('/bi/diagnostics', requireAssistant('bi'), aiLimiter, getBiDiagnostics);

// Consulta do orçamento: apenas administradores.
router.get('/usage', adminMiddleware, getUsage);

// Permissões (ver ai.access.js): Geral para qualquer perfil autenticado;
// Institucional e BI apenas para administradores. A autenticação/autorização
// ocorre antes do limite de consumo.
router.get('/:assistant/conversations', requireAssistant(), aiLimiter, listConversations);
router.post('/:assistant/conversations', requireAssistant(), aiLimiter, createConversation);

// Estas rotas identificam a conversa pelo id: a autorização por assistente é
// aplicada no controlador, depois de saber a que assistente a conversa pertence.
router.get('/conversations/:conversationId', authMiddleware, aiLimiter, getConversation);
router.delete('/conversations/:conversationId', authMiddleware, aiLimiter, deleteConversation);

router.post('/general/messages', requireAssistant('general'), aiLimiter, sendMessage);
router.post('/institutional/messages', requireAssistant('institutional'), aiLimiter, sendMessage);
router.post('/bi/messages', requireAssistant('bi'), aiLimiter, sendMessage);

module.exports = router;
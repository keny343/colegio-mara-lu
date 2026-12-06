const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { authMiddleware, adminMiddleware } = require('../../middleware/auth');
const { sendMessage } = require('./ai.controller');

const router = express.Router();

// Limite dedicado para conter abuso e consumo inesperado da API de IA.
// O limitador global da API continua também activo.
const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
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

const assistant = (name) => (req, res, next) => {
  req.params.assistant = name;
  next();
};

// O assistente geral e o institucional exigem sessão autenticada.
// O BI exige autorização administrativa validada no backend.
// Todos os pedidos passam pelo limitador dedicado.
router.post('/general/messages', aiLimiter, authMiddleware, assistant('general'), sendMessage);
router.post('/institutional/messages', aiLimiter, authMiddleware, assistant('institutional'), sendMessage);
router.post('/bi/messages', aiLimiter, adminMiddleware, assistant('bi'), sendMessage);

module.exports = router;

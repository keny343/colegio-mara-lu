const express = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { authMiddleware, adminMiddleware } = require('../../middleware/auth');
const { sendMessage, getUsage } = require('./ai.controller');
const { sendInstitutionalMessage } = require('./ai.institutional.controller');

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

const assistant = (name) => (req, res, next) => {
  req.params.assistant = name;
  next();
};

// Consulta do orçamento: apenas administradores.
router.get('/usage', adminMiddleware, getUsage);

// A autenticação/autorização ocorre antes do limite de consumo.
// O BI exige perfil admin validado no backend.
router.post('/general/messages', authMiddleware, aiLimiter, assistant('general'), sendMessage);
router.post('/institutional/messages', adminMiddleware, aiLimiter, sendInstitutionalMessage);
router.post('/bi/messages', adminMiddleware, aiLimiter, assistant('bi'), sendMessage);

module.exports = router;

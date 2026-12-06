const express = require('express');
const { authMiddleware, adminMiddleware } = require('../../middleware/auth');
const { sendMessage } = require('./ai.controller');

const router = express.Router();

const assistant = (name) => (req, res, next) => {
  req.params.assistant = name;
  next();
};

// O assistente geral e o institucional exigem sessão autenticada.
// O BI exige autorização administrativa validada no backend.
router.post('/general/messages', authMiddleware, assistant('general'), sendMessage);
router.post('/institutional/messages', authMiddleware, assistant('institutional'), sendMessage);
router.post('/bi/messages', adminMiddleware, assistant('bi'), sendMessage);

module.exports = router;

const express = require('express');
const { authMiddleware, adminMiddleware } = require('../../middleware/auth');
const { sendMessage } = require('./ai.controller');

const router = express.Router();

// O assistente geral e o institucional exigem sessão autenticada.
// O BI exige autorização administrativa validada no backend.
router.post('/general/messages', authMiddleware, sendMessage);
router.post('/institutional/messages', authMiddleware, sendMessage);
router.post('/bi/messages', adminMiddleware, sendMessage);

module.exports = router;

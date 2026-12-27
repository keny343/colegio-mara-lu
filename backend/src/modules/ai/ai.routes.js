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
  getEngineDiagnostics,
  listMemories,
  deleteMemory,
  clearMemories,
  exportBiMessage,
  getPainelDireccao,
  getTurmaAlunos,
  getMetas,
  updateMetas,
  getSeguimento,
  getAnalise,
  postCenario,
  getImpacto,
  previewAlerts,
  getMonitorizacao,
  verificarMonitorizacao,
  sendAlerts,
} = require('./ai.controller');
const {
  listPlans,
  previewMissingAssessments,
  getPlan,
  approvePlan,
  rejectPlan,
  executePlan,
  verifyPlan,
} = require('./ai.interventions.controller');

const router = express.Router();

// Limites independentes por utilizador e por assistente.
// Assim, utilizar o Assistente Geral não consome o orçamento do BI ou Institucional.
const userAssistantKey = (req) => req.user?.id
  ? `user:${req.user.id}:assistant:${req.params.assistant || 'conversation'}`
  : ipKeyGenerator(req.ip);

const createAssistantLimiter = ({ limit, message, keyGenerator = userAssistantKey }) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    keyGenerator,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({
      success: false,
      message,
      requestId: req.requestId || null,
    }),
  });

// Até 20 mensagens por utilizador, por assistente, a cada 15 minutos.
const assistantMessageLimiter = createAssistantLimiter({
  limit: 20,
  message: 'Atingiu o limite de mensagens deste assistente. Tente novamente mais tarde.',
});

// Operações de histórico/conversas não consomem o limite de mensagens.
const assistantConversationLimiter = createAssistantLimiter({
  limit: 120,
  message: 'Atingiu o limite de operações de conversação. Tente novamente mais tarde.',
  keyGenerator: (req) => req.user?.id
    ? `user:${req.user.id}:assistant-conversations`
    : ipKeyGenerator(req.ip),
});

// Diagnóstico tem um limite próprio e não consome mensagens do BI.
const assistantDiagnosticsLimiter = createAssistantLimiter({
  limit: 10,
  message: 'Demasiados pedidos de diagnóstico. Tente novamente mais tarde.',
  keyGenerator: (req) => req.user?.id
    ? `user:${req.user.id}:assistant-diagnostics`
    : ipKeyGenerator(req.ip),
});

// Diagnóstico da ligação analítica BI: apenas administradores.
router.get('/bi/diagnostics', requireAssistant('bi'), assistantDiagnosticsLimiter, getBiDiagnostics);

// Diagnóstico do motor de IA partilhado (configuração, modelo e preços): apenas administradores.
router.get('/engine/diagnostics', adminMiddleware, assistantDiagnosticsLimiter, getEngineDiagnostics);

// Planos de intervenção: leitura e alterações têm orçamentos separados.
// Consultas de lista/detalhe/actualização da página não consomem o limite
// reservado para pré-visualizar, autorizar, rejeitar, executar ou verificar.
const interventionKey = (req) => req.user?.id
  ? `user:${req.user.id}:assistant-interventions`
  : ipKeyGenerator(req.ip);

const assistantInterventionReadLimiter = createAssistantLimiter({
  limit: 120,
  message: 'Atingiu o limite de consultas aos planos de intervenção. Tente novamente mais tarde.',
  keyGenerator: interventionKey,
});

const assistantInterventionWriteLimiter = createAssistantLimiter({
  limit: 12,
  message: 'Atingiu o limite de operações de intervenção. Tente novamente mais tarde.',
  keyGenerator: interventionKey,
});

router.get('/bi/interventions', requireAssistant('bi'), assistantInterventionReadLimiter, listPlans);
router.post(
  '/bi/interventions/missing-assessments/preview',
  requireAssistant('bi'),
  assistantInterventionWriteLimiter,
  previewMissingAssessments
);
router.get('/bi/interventions/:planId', requireAssistant('bi'), assistantInterventionReadLimiter, getPlan);
router.post('/bi/interventions/:planId/approve', requireAssistant('bi'), assistantInterventionWriteLimiter, approvePlan);
router.post('/bi/interventions/:planId/reject', requireAssistant('bi'), assistantInterventionWriteLimiter, rejectPlan);
router.post('/bi/interventions/:planId/execute', requireAssistant('bi'), assistantInterventionWriteLimiter, executePlan);
router.post('/bi/interventions/:planId/verify', requireAssistant('bi'), assistantInterventionWriteLimiter, verifyPlan);

// Consulta do orçamento: apenas administradores.
router.get('/usage', adminMiddleware, getUsage);

// Permissões (ver ai.access.js): Geral para qualquer perfil autenticado;
// Institucional e BI apenas para administradores. A autenticação/autorização
// ocorre antes do limite de consumo.
router.get('/:assistant/conversations', requireAssistant(), assistantConversationLimiter, listConversations);
router.post('/:assistant/conversations', requireAssistant(), assistantConversationLimiter, createConversation);

// Memória de longo prazo do próprio utilizador, por assistente (ver ai.memory.js).
router.get('/:assistant/memories', requireAssistant(), assistantConversationLimiter, listMemories);
router.delete('/:assistant/memories', requireAssistant(), assistantConversationLimiter, clearMemories);
router.delete('/:assistant/memories/:memoryId', requireAssistant(), assistantConversationLimiter, deleteMemory);

// Estas rotas identificam a conversa pelo id: a autorização por assistente é
// aplicada no controlador, depois de saber a que assistente a conversa pertence.
router.get('/conversations/:conversationId', authMiddleware, assistantConversationLimiter, getConversation);
router.delete('/conversations/:conversationId', authMiddleware, assistantConversationLimiter, deleteConversation);

router.post('/general/messages', requireAssistant('general'), assistantMessageLimiter, sendMessage);
router.post('/institutional/messages', requireAssistant('institutional'), assistantMessageLimiter, sendMessage);
router.post('/bi/messages', requireAssistant('bi'), assistantMessageLimiter, sendMessage);
router.post('/bi/alerts/preview', requireAssistant('bi'), assistantInterventionWriteLimiter, previewAlerts);
router.post('/bi/alerts/send', requireAssistant('bi'), assistantInterventionWriteLimiter, sendAlerts);
router.get('/bi/painel', requireAssistant('bi'), assistantConversationLimiter, getPainelDireccao);
router.get('/bi/turmas/:turmaId/alunos', requireAssistant('bi'), assistantConversationLimiter, getTurmaAlunos);
router.get('/bi/metas', requireAssistant('bi'), assistantConversationLimiter, getMetas);
router.put('/bi/metas', requireAssistant('bi'), assistantInterventionWriteLimiter, updateMetas);
router.get('/bi/seguimento', requireAssistant('bi'), assistantConversationLimiter, getSeguimento);
router.get('/bi/analise/impacto', requireAssistant('bi'), assistantConversationLimiter, getImpacto);
router.post('/bi/analise/cenario', requireAssistant('bi'), assistantConversationLimiter, postCenario);
router.get('/bi/analise/:tipo', requireAssistant('bi'), assistantConversationLimiter, getAnalise);
router.get('/bi/monitorizacao', requireAssistant('bi'), assistantConversationLimiter, getMonitorizacao);
router.post('/bi/monitorizacao/verificar', requireAssistant('bi'), assistantInterventionWriteLimiter, verificarMonitorizacao);
router.get('/bi/messages/:messageId/export', requireAssistant('bi'), assistantConversationLimiter, exportBiMessage);

module.exports = router;
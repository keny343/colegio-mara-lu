const express = require('express');
const router = express.Router();
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const auditService = require('../services/analyticsAuditService');
const diagnosticsService = require('../services/analyticsDiagnosticsService');

// Cada diagnóstico abre uma ligação nova ao Aiven: limite conservador.
const diagnosticsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 6,
  keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip)),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({
    success: false,
    message: 'Demasiados diagnósticos seguidos. Aguarde um minuto.',
  }),
});

// Este router é montado sob /admin/analytics e protegido por adminMiddleware.
// Não existe endpoint de SQL livre.
function handleError(res, error) {
  if (error.code === 'ANALYTICS_DB_NOT_CONFIGURED') {
    return res.status(503).json({
      message: 'A ligação analítica ainda não está configurada.',
      code: error.code,
    });
  }
  if (
    error.code === 'ANALYTICS_WRONG_DATABASE' ||
    error.code === 'ENOTFOUND' ||
    error.code === 'ECONNREFUSED' ||
    error.code === 'ETIMEDOUT' ||
    error.code === 'ECONNRESET'
  ) {
    return res.status(503).json({
      message: 'A base de dados analítica está indisponível ou mal configurada.',
      code: error.code,
    });
  }
  console.error('[analytics-gateway] Erro:', error.message);
  return res.status(500).json({
    message: 'Não foi possível executar a consulta analítica.',
  });
}

// Diagnóstico independente do BI: testa a ligação, a identidade, o TLS, os privilégios e as tabelas.
router.get('/diagnostics', diagnosticsLimiter, async (req, res) => {
  try {
    const data = await diagnosticsService.runDiagnostics();
    return res.json({ success: true, data });
  } catch (error) {
    console.error('[analytics-diagnostics] Erro inesperado:', error.code || error.message);
    return res.status(500).json({ success: false, message: 'Não foi possível executar o diagnóstico.' });
  }
});

router.get('/connection', async (req, res) => {
  try {
    const data = await auditService.getConnectionInfo();
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get('/audit/periods', async (req, res) => {
  try {
    const data = await auditService.getPeriods();
    return res.json({ success: true, database: 'defaultdb', data });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get('/audit/evaluation-config', async (req, res) => {
  try {
    const data = await auditService.getEvaluationConfig();
    return res.json({ success: true, database: 'defaultdb', data });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get('/audit/sample-notes', async (req, res) => {
  try {
    const data = await auditService.getSampleNotes(req.query.limit);
    return res.json({
      success: true,
      database: 'defaultdb',
      count: data.length,
      data,
    });
  } catch (error) {
    return handleError(res, error);
  }
});

module.exports = router;
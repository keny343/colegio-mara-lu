const db = require('../../config/database');
const aiSchema = require('./ai.schema');

/**
 * Regista um pedido de assistente sem conteúdo de mensagem, PII ou SQL.
 * A auditoria nunca deve derrubar a resposta ao utilizador.
 */
async function logRequest({
  requestId = null,
  userId = null,
  userRole = null,
  assistant,
  status,
  mode = null,
  model = null,
  durationMs = null,
  inputTokens = null,
  outputTokens = null,
  costUsd = null,
  reservedUsd = null,
  errorCode = null,
  analyticsUsed = false,
}) {
  try {
    await aiSchema.assertSchemaReady();
    await db.query(
      `INSERT INTO ai_request_audit
        (request_id, user_id, user_role, assistant, status, mode, model, duration_ms,
         input_tokens, output_tokens, cost_usd, reserved_usd, error_code, analytics_used)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        requestId,
        userId,
        userRole,
        assistant,
        status,
        mode,
        model,
        durationMs,
        inputTokens,
        outputTokens,
        costUsd,
        reservedUsd,
        errorCode,
        analyticsUsed ? 1 : 0,
      ]
    );
  } catch (error) {
    console.error('[AI audit] Falha ao registar pedido:', error.code || error.message);
  }
}

async function getAssistantUsageSummary() {
  await aiSchema.assertSchemaReady();
  const [rows] = await db.query(`
    SELECT assistant,
           COUNT(*) AS requests,
           SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
           SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors,
           ROUND(SUM(COALESCE(cost_usd, 0)), 6) AS spentUsd,
           ROUND(AVG(duration_ms), 0) AS avgDurationMs
    FROM ai_request_audit
    GROUP BY assistant
    ORDER BY assistant
  `);
  return rows.map((row) => ({
    assistant: row.assistant,
    requests: Number(row.requests) || 0,
    completed: Number(row.completed) || 0,
    errors: Number(row.errors) || 0,
    spentUsd: Number(row.spentUsd) || 0,
    avgDurationMs: Number(row.avgDurationMs) || 0,
  }));
}

module.exports = {
  logRequest,
  getAssistantUsageSummary,
};
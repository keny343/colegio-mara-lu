const db = require('../../config/database');

async function ensureAuditTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_request_audit (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      request_id VARCHAR(64) NULL,
      user_id INT NULL,
      user_role VARCHAR(32) NULL,
      assistant ENUM('general', 'institutional', 'bi') NOT NULL,
      status VARCHAR(32) NOT NULL,
      mode VARCHAR(32) NULL,
      duration_ms INT UNSIGNED NULL,
      input_tokens INT UNSIGNED NULL,
      output_tokens INT UNSIGNED NULL,
      cost_usd DECIMAL(12,8) NULL,
      error_code VARCHAR(64) NULL,
      analytics_used TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ai_audit_created (created_at),
      INDEX idx_ai_audit_assistant (assistant, created_at),
      INDEX idx_ai_audit_user (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

/**
 * Regista um pedido de assistente sem conteúdo de mensagem, PII ou SQL.
 */
async function logRequest({
  requestId = null,
  userId = null,
  userRole = null,
  assistant,
  status,
  mode = null,
  durationMs = null,
  inputTokens = null,
  outputTokens = null,
  costUsd = null,
  errorCode = null,
  analyticsUsed = false,
}) {
  try {
    await ensureAuditTable();
    await db.query(
      `INSERT INTO ai_request_audit
        (request_id, user_id, user_role, assistant, status, mode, duration_ms,
         input_tokens, output_tokens, cost_usd, error_code, analytics_used)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        requestId,
        userId,
        userRole,
        assistant,
        status,
        mode,
        durationMs,
        inputTokens,
        outputTokens,
        costUsd,
        errorCode,
        analyticsUsed ? 1 : 0,
      ]
    );
  } catch (error) {
    // A auditoria nunca deve derrubar a resposta ao utilizador.
    console.error('[AI audit] Falha ao registar pedido:', error.message);
  }
}

async function getAssistantUsageSummary() {
  await ensureAuditTable();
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
  ensureAuditTable,
  logRequest,
  getAssistantUsageSummary,
};

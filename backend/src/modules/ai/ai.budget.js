const crypto = require('crypto');
const db = require('../../config/database');
const aiSchema = require('./ai.schema');

const DEFAULT_BUDGET_USD = 5;
// Preços em USD por milhão de tokens (nível standard, contexto curto).
// Modelo e preços confirmados em 2026-12-06 na documentação oficial da OpenAI
// (developers.openai.com/api/docs/pricing). Os níveis Fast/prioridade e de contexto
// longo custam mais e não são usados, porque os pedidos não enviam service_tier.
// Rever sempre que o modelo (OPENAI_MODEL) ou a tabela de preços mudar.
const MODEL_PRICES = Object.freeze({
  'gpt-6-luna': { input: 0.10, output: 0.50 },
});
const MAX_OUTPUT_TOKENS = 400;
// Reservas não liquidadas ao fim deste prazo são cobradas conservadoramente.
const RESERVATION_TTL_MINUTES = 24 * 60;

function getModelPricing(model) {
  return MODEL_PRICES[model] || null;
}

// `pricing` permite ao motor passar o preço do fornecedor activo (ex.: 0 num
// plano gratuito); sem ele, usa-se a tabela MODEL_PRICES.
function estimateCostUsd({ inputChars, outputTokens, model, pricing: override = null }) {
  const pricing = override || getModelPricing(model);
  if (!pricing) {
    const error = new Error('O modelo configurado não tem preços definidos no controlo de orçamento.');
    error.status = 503;
    throw error;
  }

  // Estimativa conservadora: 1 token por cada 3 caracteres, mais 20% de margem.
  const estimatedInputTokens = Math.ceil(Math.max(0, inputChars) / 3 * 1.2);
  const estimatedOutputTokens = Math.ceil(Math.max(0, outputTokens) * 1.2);
  return (
    (estimatedInputTokens * pricing.input + estimatedOutputTokens * pricing.output) /
    1_000_000
  );
}

function calculateActualCost(usage, model, override = null) {
  const pricing = override || getModelPricing(model);
  if (!pricing || !usage) return null;
  const input = Number(usage.inputTokens) || 0;
  const output = Number(usage.outputTokens) || 0;
  return (input * pricing.input + output * pricing.output) / 1_000_000;
}

// Cobra conservadoramente as reservas expiradas (cujo consumo nunca foi confirmado)
// e regista-as no ledger, para que nenhum custo se perca. Corre dentro da transacção
// que já detém o bloqueio do orçamento.
async function chargeExpiredReservations(connection) {
  const [expired] = await connection.query(
    'SELECT id, amount_usd FROM ai_usage_reservations WHERE expires_at <= UTC_TIMESTAMP() FOR UPDATE'
  );
  if (!expired.length) return 0;

  const ids = expired.map((row) => row.id);
  const total = expired.reduce((sum, row) => sum + Number(row.amount_usd), 0);
  await connection.query(
    `UPDATE ai_usage_ledger
        SET status = 'expired_charged', actual_usd = reserved_usd, settled_at = UTC_TIMESTAMP()
      WHERE request_id IN (?) AND status = 'reserved'`,
    [ids]
  );
  await connection.query('UPDATE ai_usage_budget SET spent_usd = spent_usd + ? WHERE id = 1', [total]);
  await connection.query('DELETE FROM ai_usage_reservations WHERE id IN (?)', [ids]);
  return total;
}

/**
 * Reserva orçamento antes de chamar o fornecedor de IA. O bloqueio da linha do
 * orçamento (FOR UPDATE) serializa pedidos simultâneos, que nunca conseguem
 * ultrapassar o limite. Devolve o identificador do pedido (reserva + ledger).
 */
async function reserveBudget(amountUsd, { assistant = null, userId = null, model = null } = {}) {
  await aiSchema.assertSchemaReady();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [budgetRows] = await connection.query(
      'SELECT budget_usd, spent_usd FROM ai_usage_budget WHERE id = 1 FOR UPDATE'
    );
    if (!budgetRows.length) throw aiSchema.migrationPendingError(['ai_usage_budget']);

    await chargeExpiredReservations(connection);

    const [rows] = await connection.query(`
      SELECT b.budget_usd, b.spent_usd,
        COALESCE((SELECT SUM(amount_usd) FROM ai_usage_reservations), 0) AS reserved_usd
      FROM ai_usage_budget b
      WHERE b.id = 1
    `);
    const budget = rows[0];
    const available = Number(budget.budget_usd) - Number(budget.spent_usd) - Number(budget.reserved_usd);
    if (amountUsd > available) {
      await connection.rollback();
      const error = new Error('O orçamento de utilização da IA foi atingido. Novas chamadas estão temporariamente bloqueadas.');
      error.status = 429;
      error.code = 'AI_BUDGET_EXHAUSTED';
      throw error;
    }

    const requestId = crypto.randomUUID();
    await connection.query(
      'INSERT INTO ai_usage_reservations (id, amount_usd, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE))',
      [requestId, amountUsd, RESERVATION_TTL_MINUTES]
    );
    await connection.query(
      `INSERT INTO ai_usage_ledger (request_id, assistant, user_id, model, status, reserved_usd)
       VALUES (?, ?, ?, ?, 'reserved', ?)`,
      [requestId, assistant || 'general', userId, model, amountUsd]
    );
    await connection.commit();
    return requestId;
  } catch (error) {
    try { await connection.rollback(); } catch (_) { /* já terminada */ }
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Liquida uma reserva com o custo real (ou estimado). Idempotente: se a reserva
 * já foi liquidada ou cobrada por expiração, não volta a somar o custo.
 */
async function settleBudget(
  reservationId,
  actualCostUsd,
  { usage = null, estimated = false } = {}
) {
  await aiSchema.assertSchemaReady();
  const cost = Math.max(0, Number(actualCostUsd) || 0);
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    // O bloqueio do orçamento mantém a mesma ordem de bloqueio que reserveBudget.
    await connection.query('SELECT id FROM ai_usage_budget WHERE id = 1 FOR UPDATE');
    const [reservations] = await connection.query(
      'SELECT id FROM ai_usage_reservations WHERE id = ? FOR UPDATE',
      [reservationId]
    );
    let settled = false;
    if (reservations.length) {
      await connection.query('UPDATE ai_usage_budget SET spent_usd = spent_usd + ? WHERE id = 1', [cost]);
      await connection.query('DELETE FROM ai_usage_reservations WHERE id = ?', [reservationId]);
      await connection.query(
        `UPDATE ai_usage_ledger
            SET status = ?, actual_usd = ?, input_tokens = ?, output_tokens = ?, settled_at = UTC_TIMESTAMP()
          WHERE request_id = ?`,
        [
          estimated ? 'settled_estimated' : 'settled',
          cost,
          usage ? Number(usage.inputTokens) || 0 : null,
          usage ? Number(usage.outputTokens) || 0 : null,
          reservationId,
        ]
      );
      settled = true;
    }
    await connection.commit();
    return { settled, costUsd: cost };
  } catch (error) {
    try { await connection.rollback(); } catch (_) { /* já terminada */ }
    throw error;
  } finally {
    connection.release();
  }
}

// Liberta uma reserva quando se tem certeza de que o fornecedor nunca foi contactado.
async function releaseBudget(reservationId) {
  await aiSchema.assertSchemaReady();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query('SELECT id FROM ai_usage_budget WHERE id = 1 FOR UPDATE');
    const [result] = await connection.query('DELETE FROM ai_usage_reservations WHERE id = ?', [reservationId]);
    if (result.affectedRows) {
      await connection.query(
        `UPDATE ai_usage_ledger SET status = 'released', actual_usd = 0, settled_at = UTC_TIMESTAMP()
          WHERE request_id = ? AND status = 'reserved'`,
        [reservationId]
      );
    }
    await connection.commit();
  } catch (error) {
    try { await connection.rollback(); } catch (_) { /* já terminada */ }
    throw error;
  } finally {
    connection.release();
  }
}

async function getBudgetStatus() {
  await aiSchema.assertSchemaReady();
  const [rows] = await db.query(`
    SELECT b.budget_usd, b.spent_usd,
      COALESCE((SELECT SUM(amount_usd) FROM ai_usage_reservations), 0) AS reserved_usd
    FROM ai_usage_budget b
    WHERE b.id = 1
  `);
  if (!rows.length) throw aiSchema.migrationPendingError(['ai_usage_budget']);
  const row = rows[0];
  const budgetUsd = Number(row.budget_usd);
  const spentUsd = Number(row.spent_usd);
  // Reservas expiradas ainda não cobradas continuam contadas como reservadas (cobrança conservadora).
  const reservedUsd = Number(row.reserved_usd);
  return {
    budgetUsd,
    spentUsd,
    reservedUsd,
    availableUsd: Math.max(0, budgetUsd - spentUsd - reservedUsd),
    percentUsed: budgetUsd > 0 ? Math.min(100, (spentUsd / budgetUsd) * 100) : 100,
  };
}

// Consumo acumulado por assistente, a partir do ledger persistente.
async function getUsageByAssistant() {
  await aiSchema.assertSchemaReady();
  const [rows] = await db.query(`
    SELECT assistant,
           COUNT(*) AS requests,
           SUM(status IN ('settled', 'settled_estimated')) AS settled,
           SUM(status = 'expired_charged') AS expiredCharged,
           SUM(status = 'reserved') AS pending,
           ROUND(SUM(CASE WHEN status IN ('settled', 'settled_estimated', 'expired_charged')
                          THEN COALESCE(actual_usd, 0) ELSE 0 END), 6) AS spentUsd,
           COALESCE(SUM(input_tokens), 0) AS inputTokens,
           COALESCE(SUM(output_tokens), 0) AS outputTokens
    FROM ai_usage_ledger
    GROUP BY assistant
    ORDER BY spentUsd DESC
  `);
  return rows.map((row) => ({
    assistant: row.assistant,
    requests: Number(row.requests) || 0,
    settled: Number(row.settled) || 0,
    expiredCharged: Number(row.expiredCharged) || 0,
    pending: Number(row.pending) || 0,
    spentUsd: Number(row.spentUsd) || 0,
    inputTokens: Number(row.inputTokens) || 0,
    outputTokens: Number(row.outputTokens) || 0,
  }));
}

module.exports = {
  DEFAULT_BUDGET_USD,
  MAX_OUTPUT_TOKENS,
  MODEL_PRICES,
  getModelPricing,
  estimateCostUsd,
  calculateActualCost,
  reserveBudget,
  settleBudget,
  releaseBudget,
  getBudgetStatus,
  getUsageByAssistant,
};
const db = require('../../config/database');

const DEFAULT_BUDGET_USD = 5;
const MODEL_PRICES = Object.freeze({
  'gpt-6-luna': { input: 0.10, output: 0.50 },
});
const MAX_OUTPUT_TOKENS = 400;
// Mantém reservas por 24 horas para proteger chamadas cujo custo ainda não foi confirmado.
const RESERVATION_TTL_MINUTES = 24 * 60;

function getModelPricing(model) {
  return MODEL_PRICES[model] || null;
}

function estimateCostUsd({ inputChars, outputTokens, model }) {
  const pricing = getModelPricing(model);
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

async function ensureBudgetTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_usage_budget (
      id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
      budget_usd DECIMAL(12,6) NOT NULL,
      spent_usd DECIMAL(12,6) NOT NULL DEFAULT 0,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_usage_reservations (
      id CHAR(36) NOT NULL PRIMARY KEY,
      amount_usd DECIMAL(12,6) NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ai_reservations_expiry (expires_at)
    ) ENGINE=InnoDB
  `);

  const configuredBudget = Number(process.env.AI_BUDGET_USD || DEFAULT_BUDGET_USD);
  const budget = Number.isFinite(configuredBudget) && configuredBudget > 0
    ? Math.min(configuredBudget, DEFAULT_BUDGET_USD)
    : DEFAULT_BUDGET_USD;

  await db.query(
    'INSERT IGNORE INTO ai_usage_budget (id, budget_usd, spent_usd) VALUES (1, ?, 0)',
    [budget]
  );
}

async function reserveBudget(amountUsd) {
  await ensureBudgetTables();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query('SELECT id FROM ai_usage_budget WHERE id = 1 FOR UPDATE');
    await connection.query('DELETE FROM ai_usage_reservations WHERE expires_at <= UTC_TIMESTAMP()');

    const [rows] = await connection.query(`
      SELECT b.budget_usd, b.spent_usd,
        COALESCE(SUM(r.amount_usd), 0) AS reserved_usd
      FROM ai_usage_budget b
      LEFT JOIN ai_usage_reservations r ON r.expires_at > UTC_TIMESTAMP()
      WHERE b.id = 1
      GROUP BY b.id
    `);

    const budget = rows[0];
    const available = Number(budget.budget_usd) - Number(budget.spent_usd) - Number(budget.reserved_usd);
    if (amountUsd > available) {
      await connection.rollback();
      const error = new Error('O orçamento de utilização da IA foi atingido. Novas chamadas estão temporariamente bloqueadas.');
      error.status = 429;
      throw error;
    }

    const reservationId = require('crypto').randomUUID();
    await connection.query(
      'INSERT INTO ai_usage_reservations (id, amount_usd, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE))',
      [reservationId, amountUsd, RESERVATION_TTL_MINUTES]
    );
    await connection.commit();
    return reservationId;
  } catch (error) {
    try { await connection.rollback(); } catch (_) {}
    throw error;
  } finally {
    connection.release();
  }
}

async function settleBudget(reservationId, actualCostUsd) {
  await ensureBudgetTables();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [reservations] = await connection.query(
      'SELECT id FROM ai_usage_reservations WHERE id = ? FOR UPDATE',
      [reservationId]
    );
    if (reservations.length) {
      await connection.query(
        'UPDATE ai_usage_budget SET spent_usd = spent_usd + ? WHERE id = 1',
        [Math.max(0, actualCostUsd)]
      );
      await connection.query('DELETE FROM ai_usage_reservations WHERE id = ?', [reservationId]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function getBudgetStatus() {
  await ensureBudgetTables();
  const [rows] = await db.query(`
    SELECT b.budget_usd, b.spent_usd,
      COALESCE((SELECT SUM(amount_usd) FROM ai_usage_reservations WHERE expires_at > UTC_TIMESTAMP()), 0) AS reserved_usd
    FROM ai_usage_budget b
    WHERE b.id = 1
  `);
  const row = rows[0];
  const budgetUsd = Number(row.budget_usd);
  const spentUsd = Number(row.spent_usd);
  const reservedUsd = Number(row.reserved_usd);
  return {
    budgetUsd,
    spentUsd,
    reservedUsd,
    availableUsd: Math.max(0, budgetUsd - spentUsd - reservedUsd),
    percentUsed: budgetUsd > 0 ? Math.min(100, (spentUsd / budgetUsd) * 100) : 100,
  };
}

async function releaseBudget(reservationId) {
  await ensureBudgetTables();
  await db.query('DELETE FROM ai_usage_reservations WHERE id = ?', [reservationId]);
}

function calculateActualCost(usage, model) {
  const pricing = getModelPricing(model);
  if (!pricing || !usage) return null;
  const input = Number(usage.inputTokens) || 0;
  const output = Number(usage.outputTokens) || 0;
  return (input * pricing.input + output * pricing.output) / 1_000_000;
}

module.exports = {
  DEFAULT_BUDGET_USD,
  MAX_OUTPUT_TOKENS,
  MODEL_PRICES,
  getModelPricing,
  estimateCostUsd,
  reserveBudget,
  settleBudget,
  releaseBudget,
  getBudgetStatus,
  calculateActualCost,
};

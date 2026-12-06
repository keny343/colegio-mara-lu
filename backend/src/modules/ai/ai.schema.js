const db = require('../../config/database');

// Tabelas que a migração backend/migrations/ai/001_ai_assistants.sql deve ter criado.
const REQUIRED_TABLES = Object.freeze([
  'ai_conversations',
  'ai_messages',
  'ai_usage_budget',
  'ai_usage_reservations',
  'ai_usage_ledger',
]);

let verified = false;
let pending = null;

function migrationPendingError(missing) {
  const error = new Error(
    'A estrutura da base de dados dos assistentes de IA está incompleta. Contacte a administração.'
  );
  error.status = 503;
  error.code = 'AI_MIGRATION_PENDING';
  error.missing = missing;
  return error;
}

/**
 * Verifica (uma única vez por processo, depois de sucesso) se a migração foi aplicada.
 * Não cria tabelas: a criação é feita pela migração SQL documentada.
 */
async function assertSchemaReady() {
  if (verified) return;
  if (!pending) {
    pending = (async () => {
      const [rows] = await db.query(
        `SELECT TABLE_NAME AS tableName FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)`,
        [REQUIRED_TABLES]
      );
      const present = new Set(rows.map((row) => row.tableName));
      const missing = REQUIRED_TABLES.filter((name) => !present.has(name));
      if (missing.length) throw migrationPendingError(missing);
      verified = true;
    })().finally(() => {
      pending = null;
    });
  }
  await pending;
}

function resetForTests() {
  verified = false;
  pending = null;
}

module.exports = { REQUIRED_TABLES, assertSchemaReady, migrationPendingError, resetForTests };
const crypto = require('crypto');
const db = require('../../config/database');
const aiSchema = require('./ai.schema');
const aiAccess = require('./ai.access');

const MAX_TITLE_LENGTH = 120;
const MAX_MESSAGE_LENGTH = 4000;
// Número máximo de mensagens persistidas usadas como contexto de cada chamada.
const HISTORY_LIMIT = 10;
const CONVERSATION_LIST_LIMIT = 50;
const CONVERSATION_MESSAGE_LIMIT = 200;

// Política de retenção: as conversas ficam associadas ao utilizador até este
// utilizador as eliminar (ou a conta ser removida). Ver docs/AI_ASSISTANTS.md.

const SECRET_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

// Remove tokens/chaves evidentes antes de persistir. Não substitui a regra de
// nunca pedir segredos ao utilizador; é uma barreira adicional.
function redactSecrets(text) {
  return SECRET_PATTERNS.reduce((value, pattern) => value.replace(pattern, '[removido]'), String(text || ''));
}

function notFound() {
  const error = new Error('Conversa não encontrada.');
  error.status = 404;
  return error;
}

function assertAssistant(assistant) {
  if (!aiAccess.isKnownAssistant(assistant)) {
    const error = new Error('Assistente não suportado.');
    error.status = 404;
    throw error;
  }
}

function makeTitle(message) {
  const clean = redactSecrets(message)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TITLE_LENGTH);
  return clean || 'Nova conversa';
}

async function listConversations(userId, assistant) {
  assertAssistant(assistant);
  await aiSchema.assertSchemaReady();
  const [rows] = await db.query(
    `SELECT id, assistant, title, created_at AS createdAt, updated_at AS updatedAt
     FROM ai_conversations
     WHERE user_id = ? AND assistant = ?
     ORDER BY updated_at DESC
     LIMIT ${CONVERSATION_LIST_LIMIT}`,
    [userId, assistant]
  );
  return rows;
}

// Devolve apenas o assistente de uma conversa do próprio utilizador (para autorização).
async function getOwnedConversationAssistant(userId, conversationId) {
  await aiSchema.assertSchemaReady();
  const [rows] = await db.query(
    'SELECT assistant FROM ai_conversations WHERE id = ? AND user_id = ? LIMIT 1',
    [conversationId, userId]
  );
  if (!rows.length) throw notFound();
  return rows[0].assistant;
}

async function getConversation(user, conversationId) {
  const assistant = await getOwnedConversationAssistant(user.id, conversationId);
  aiAccess.assertAssistantAccess(user, assistant);

  const [conversations] = await db.query(
    `SELECT id, assistant, title, created_at AS createdAt, updated_at AS updatedAt
     FROM ai_conversations
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [conversationId, user.id]
  );
  if (!conversations.length) throw notFound();

  const [messages] = await db.query(
    `SELECT id, role, content, mode, status, meta_json AS metaJson, created_at AS createdAt
     FROM ai_messages
     WHERE conversation_id = ?
     ORDER BY sequence_id ASC
     LIMIT ${CONVERSATION_MESSAGE_LIMIT}`,
    [conversationId]
  );

  return {
    ...conversations[0],
    messages: messages.map((item) => ({
      id: item.id,
      role: item.role,
      content: item.content,
      mode: item.mode,
      status: item.status,
      meta: item.metaJson
        ? typeof item.metaJson === 'string'
          ? JSON.parse(item.metaJson)
          : item.metaJson
        : null,
      createdAt: item.createdAt,
    })),
  };
}

async function createConversation(userId, assistant, firstMessage) {
  assertAssistant(assistant);
  await aiSchema.assertSchemaReady();
  const id = crypto.randomUUID();
  const title = makeTitle(firstMessage);
  await db.query(
    `INSERT INTO ai_conversations (id, user_id, assistant, title)
     VALUES (?, ?, ?, ?)`,
    [id, userId, assistant, title]
  );
  return { id, assistant, title };
}

async function ensureOwnedConversation(userId, assistant, conversationId, firstMessage) {
  assertAssistant(assistant);
  await aiSchema.assertSchemaReady();

  if (conversationId) {
    const [rows] = await db.query(
      'SELECT id, assistant FROM ai_conversations WHERE id = ? AND user_id = ? LIMIT 1',
      [conversationId, userId]
    );
    if (!rows.length) throw notFound();
    if (rows[0].assistant !== assistant) {
      const error = new Error('A conversa não pertence a este assistente.');
      error.status = 400;
      throw error;
    }
    return conversationId;
  }

  const created = await createConversation(userId, assistant, firstMessage);
  return created.id;
}

/**
 * Histórico controlado pelo servidor: devolve as últimas mensagens persistidas
 * (apenas papéis user/assistant e respostas concluídas) de uma conversa que já
 * foi validada como pertencente ao utilizador e ao assistente correctos.
 * O browser não consegue injectar mensagens com papel de assistente ou sistema.
 */
async function loadHistory(conversationId, limit = HISTORY_LIMIT) {
  await aiSchema.assertSchemaReady();
  const safeLimit = Math.min(HISTORY_LIMIT, Math.max(1, Number.parseInt(limit, 10) || HISTORY_LIMIT));
  const [rows] = await db.query(
    `SELECT role, content FROM (
       SELECT role, content, created_at, id, sequence_id
       FROM ai_messages
       WHERE conversation_id = ?
         AND role IN ('user', 'assistant')
         AND status IN ('sent', 'completed')
       ORDER BY sequence_id DESC
       LIMIT ${safeLimit}
     ) recent
     ORDER BY sequence_id ASC`,
    [conversationId]
  );
  return rows.map((row) => ({
    role: row.role,
    content: String(row.content || '').slice(0, MAX_MESSAGE_LENGTH),
  }));
}

async function appendMessage({
  conversationId,
  role,
  content,
  mode = null,
  status = 'completed',
  meta = null,
}) {
  await aiSchema.assertSchemaReady();
  const id = crypto.randomUUID();
  const safeContent = redactSecrets(content).slice(0, MAX_MESSAGE_LENGTH * 4);
  await db.query(
    `INSERT INTO ai_messages (id, conversation_id, role, content, mode, status, meta_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      conversationId,
      role,
      safeContent,
      mode,
      status,
      meta ? JSON.stringify(meta) : null,
    ]
  );
  await db.query(
    'UPDATE ai_conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [conversationId]
  );
  return id;
}

/**
 * Mensagem de resposta de um assistente, só se a conversa for do utilizador.
 * Usada para exportar relatórios a partir do que foi guardado no servidor.
 */
async function getOwnedAssistantMessage(userId, assistant, messageId) {
  await aiSchema.assertSchemaReady();
  if (!/^[0-9a-f-]{36}$/i.test(String(messageId || ''))) throw notFound();
  const [rows] = await db.query(
    `SELECT m.id, m.content, m.meta_json AS metaJson, m.created_at AS createdAt
     FROM ai_messages m
     INNER JOIN ai_conversations c ON c.id = m.conversation_id
     WHERE m.id = ? AND c.user_id = ? AND c.assistant = ?
       AND m.role = 'assistant' AND m.status = 'completed'
     LIMIT 1`,
    [messageId, userId, assistant]
  );
  if (!rows.length) throw notFound();
  const row = rows[0];
  let meta = null;
  try {
    meta = row.metaJson ? (typeof row.metaJson === 'string' ? JSON.parse(row.metaJson) : row.metaJson) : null;
  } catch (_) {
    meta = null;
  }
  return { id: row.id, content: row.content, meta, createdAt: row.createdAt };
}

async function deleteConversation(user, conversationId) {
  const assistant = await getOwnedConversationAssistant(user.id, conversationId);
  aiAccess.assertAssistantAccess(user, assistant);
  const [result] = await db.query(
    'DELETE FROM ai_conversations WHERE id = ? AND user_id = ?',
    [conversationId, user.id]
  );
  if (!result.affectedRows) throw notFound();
}

module.exports = {
  HISTORY_LIMIT,
  redactSecrets,
  listConversations,
  getConversation,
  createConversation,
  ensureOwnedConversation,
  loadHistory,
  appendMessage,
  getOwnedAssistantMessage,
  deleteConversation,
};
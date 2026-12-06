const db = require('../../config/database');
const crypto = require('crypto');

const ASSISTANT_IDS = new Set(['general', 'institutional', 'bi']);
const MAX_TITLE_LENGTH = 120;
const MAX_MESSAGE_LENGTH = 4000;

async function ensureConversationTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_conversations (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id INT NOT NULL,
      assistant ENUM('general', 'institutional', 'bi') NOT NULL,
      title VARCHAR(120) NOT NULL DEFAULT 'Nova conversa',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_ai_conversations_user_assistant (user_id, assistant, updated_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_messages (
      id CHAR(36) NOT NULL PRIMARY KEY,
      conversation_id CHAR(36) NOT NULL,
      role ENUM('user', 'assistant', 'system') NOT NULL,
      content TEXT NOT NULL,
      mode VARCHAR(32) NULL,
      status ENUM('sent', 'completed', 'error') NOT NULL DEFAULT 'completed',
      meta_json JSON NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ai_messages_conversation (conversation_id, created_at),
      CONSTRAINT fk_ai_messages_conversation
        FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

function assertAssistant(assistant) {
  if (!ASSISTANT_IDS.has(assistant)) {
    const error = new Error('Assistente não suportado.');
    error.status = 404;
    throw error;
  }
}

function makeTitle(message) {
  const clean = String(message || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TITLE_LENGTH);
  return clean || 'Nova conversa';
}

async function listConversations(userId, assistant) {
  assertAssistant(assistant);
  await ensureConversationTables();
  const [rows] = await db.query(
    `SELECT id, assistant, title, created_at AS createdAt, updated_at AS updatedAt
     FROM ai_conversations
     WHERE user_id = ? AND assistant = ?
     ORDER BY updated_at DESC
     LIMIT 50`,
    [userId, assistant]
  );
  return rows;
}

async function getConversation(userId, conversationId) {
  await ensureConversationTables();
  const [conversations] = await db.query(
    `SELECT id, assistant, title, created_at AS createdAt, updated_at AS updatedAt
     FROM ai_conversations
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [conversationId, userId]
  );
  if (!conversations.length) {
    const error = new Error('Conversa não encontrada.');
    error.status = 404;
    throw error;
  }

  const [messages] = await db.query(
    `SELECT id, role, content, mode, status, meta_json AS metaJson, created_at AS createdAt
     FROM ai_messages
     WHERE conversation_id = ?
     ORDER BY created_at ASC
     LIMIT 200`,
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
  await ensureConversationTables();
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
  await ensureConversationTables();

  if (conversationId) {
    const [rows] = await db.query(
      `SELECT id, assistant FROM ai_conversations WHERE id = ? AND user_id = ? LIMIT 1`,
      [conversationId, userId]
    );
    if (!rows.length) {
      const error = new Error('Conversa não encontrada.');
      error.status = 404;
      throw error;
    }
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

async function appendMessage({
  conversationId,
  role,
  content,
  mode = null,
  status = 'completed',
  meta = null,
}) {
  await ensureConversationTables();
  const id = crypto.randomUUID();
  const safeContent = String(content || '').slice(0, MAX_MESSAGE_LENGTH * 4);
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

async function deleteConversation(userId, conversationId) {
  await ensureConversationTables();
  const [result] = await db.query(
    'DELETE FROM ai_conversations WHERE id = ? AND user_id = ?',
    [conversationId, userId]
  );
  if (!result.affectedRows) {
    const error = new Error('Conversa não encontrada.');
    error.status = 404;
    throw error;
  }
}

module.exports = {
  ensureConversationTables,
  listConversations,
  getConversation,
  createConversation,
  ensureOwnedConversation,
  appendMessage,
  deleteConversation,
};

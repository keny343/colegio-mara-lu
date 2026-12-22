-- Migração idempotente das estruturas dos três assistentes.
-- Compatível com MySQL 8.4. Não elimina nem substitui dados existentes.
-- Executar uma única vez na base de dados da aplicação (defaultdb).

CREATE TABLE IF NOT EXISTS ai_conversations (
  id CHAR(36) NOT NULL,
  user_id INT NOT NULL,
  assistant ENUM('general', 'institutional', 'bi') NOT NULL,
  title VARCHAR(120) NOT NULL DEFAULT 'Nova conversa',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_ai_conversations_owner (user_id, assistant, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- sequence_id faz parte da tabela desde o início (ver 003 para bases antigas).
-- No TiDB, AUTO_ID_CACHE=1 garante valores crescentes entre servidores; o MySQL
-- ignora o comentário /*T! ... */.
CREATE TABLE IF NOT EXISTS ai_messages (
  sequence_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT UNIQUE,
  id CHAR(36) NOT NULL,
  conversation_id CHAR(36) NOT NULL,
  role ENUM('user', 'assistant') NOT NULL,
  content TEXT NOT NULL,
  mode VARCHAR(32) NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'completed',
  meta_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_ai_messages_conversation (conversation_id, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci /*T![auto_id_cache] AUTO_ID_CACHE=1 */;

CREATE TABLE IF NOT EXISTS ai_usage_budget (
  id TINYINT UNSIGNED NOT NULL,
  budget_usd DECIMAL(12,6) NOT NULL,
  spent_usd DECIMAL(12,6) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS ai_usage_reservations (
  id CHAR(36) NOT NULL,
  amount_usd DECIMAL(12,6) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_ai_reservations_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS ai_usage_ledger (
  request_id CHAR(36) NOT NULL,
  assistant ENUM('general', 'institutional', 'bi') NOT NULL,
  user_id INT NULL,
  model VARCHAR(64) NULL,
  status ENUM('reserved', 'settled', 'settled_estimated', 'expired_charged', 'released')
    NOT NULL DEFAULT 'reserved',
  reserved_usd DECIMAL(12,6) NOT NULL,
  actual_usd DECIMAL(12,6) NULL,
  input_tokens INT UNSIGNED NULL,
  output_tokens INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  settled_at TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (request_id),
  INDEX idx_ai_ledger_assistant (assistant, created_at),
  INDEX idx_ai_ledger_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS ai_request_audit (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id VARCHAR(64) NULL,
  user_id INT NULL,
  user_role VARCHAR(32) NULL,
  assistant ENUM('general', 'institutional', 'bi') NOT NULL,
  status VARCHAR(32) NOT NULL,
  mode VARCHAR(32) NULL,
  model VARCHAR(64) NULL,
  duration_ms INT UNSIGNED NULL,
  input_tokens INT UNSIGNED NULL,
  output_tokens INT UNSIGNED NULL,
  cost_usd DECIMAL(12,8) NULL,
  reserved_usd DECIMAL(12,8) NULL,
  error_code VARCHAR(64) NULL,
  analytics_used TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_ai_audit_user (user_id, created_at),
  INDEX idx_ai_audit_assistant (assistant, created_at),
  INDEX idx_ai_audit_request (request_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Cria o orçamento inicial apenas se ainda não existir; preserva o valor actual.
INSERT IGNORE INTO ai_usage_budget (id, budget_usd, spent_usd)
VALUES (1, 5.000000, 0.000000);

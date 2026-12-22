-- Fase 3: memória de longo prazo, só com o que o utilizador pede para lembrar.
-- Isolada por utilizador e assistente; apagada com a conta do utilizador.
CREATE TABLE IF NOT EXISTS ai_user_memory (
  id CHAR(36) NOT NULL,
  user_id INT NOT NULL,
  assistant ENUM('general', 'institutional', 'bi') NOT NULL,
  content VARCHAR(300) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_ai_user_memory_owner (user_id, assistant, created_at),
  CONSTRAINT fk_ai_user_memory_user
    FOREIGN KEY (user_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

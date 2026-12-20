-- Corrige a ordem cronológica das mensagens persistidas.
-- Executar uma única vez na mesma base de dados da aplicação.
-- O AUTO_INCREMENT atribui uma sequência estável às mensagens existentes e futuras.
ALTER TABLE ai_messages
  ADD COLUMN sequence_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT UNIQUE FIRST;

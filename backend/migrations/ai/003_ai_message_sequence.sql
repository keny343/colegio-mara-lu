-- skip-if-column: ai_messages.sequence_id
-- Corrige a ordem cronológica das mensagens persistidas.
-- Só para bases criadas antes de 001 incluir sequence_id; o bootstrap salta-a
-- quando a coluna já existe (o TiDB não aceita ADD COLUMN ... AUTO_INCREMENT).
-- Executar uma única vez na mesma base de dados da aplicação.
-- O AUTO_INCREMENT atribui uma sequência estável às mensagens existentes e futuras.
ALTER TABLE ai_messages
  ADD COLUMN sequence_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT UNIQUE FIRST;

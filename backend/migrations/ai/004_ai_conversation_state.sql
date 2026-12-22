-- skip-if-column: ai_conversations.context_json
-- Fase 3: estado estruturado da conversa (classe, trimestre, turma, período).
-- Aditiva: não altera dados existentes. O runner salta-a se a coluna já existir.
ALTER TABLE ai_conversations
  ADD COLUMN context_json JSON NULL;

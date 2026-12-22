-- Migração aditiva para planos de intervenção da Assistente BI.
-- Não altera notas nem tabelas académicas existentes.
-- Executar na base de dados principal da aplicação (defaultdb).

CREATE TABLE IF NOT EXISTS ai_intervention_plans (
  id CHAR(36) NOT NULL,
  type VARCHAR(48) NOT NULL,
  status ENUM('pending_approval', 'approved', 'executed', 'rejected', 'stale') NOT NULL,
  trimestre TINYINT UNSIGNED NOT NULL,
  created_by INT NOT NULL,
  approved_by INT NULL,
  snapshot_hash CHAR(64) NOT NULL,
  snapshot_json JSON NOT NULL,
  preview_json JSON NOT NULL,
  summary_json JSON NOT NULL,
  verification_json JSON NULL,
  request_id VARCHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_at TIMESTAMP NULL DEFAULT NULL,
  executed_at TIMESTAMP NULL DEFAULT NULL,
  verified_at TIMESTAMP NULL DEFAULT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_ai_intervention_status (status, created_at),
  INDEX idx_ai_intervention_creator (created_by, created_at),
  CONSTRAINT fk_ai_intervention_created_by
    FOREIGN KEY (created_by) REFERENCES usuarios(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ai_intervention_approved_by
    FOREIGN KEY (approved_by) REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS ai_intervention_tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  plan_id CHAR(36) NOT NULL,
  turma_id INT NOT NULL,
  disciplina_id INT NOT NULL,
  trimestre TINYINT UNSIGNED NOT NULL,
  periodo_code VARCHAR(3) NOT NULL,
  professor_id INT NULL,
  professor_count INT UNSIGNED NOT NULL DEFAULT 0,
  initial_pending_students INT UNSIGNED NOT NULL,
  pending_students INT UNSIGNED NOT NULL,
  status ENUM('open', 'requires_review', 'completed') NOT NULL DEFAULT 'open',
  notification_id INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_intervention_task (plan_id, turma_id, disciplina_id, periodo_code),
  INDEX idx_ai_intervention_task_teacher (professor_id, status),
  INDEX idx_ai_intervention_task_plan (plan_id, status),
  CONSTRAINT fk_ai_intervention_task_plan
    FOREIGN KEY (plan_id) REFERENCES ai_intervention_plans(id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_intervention_task_turma
    FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ai_intervention_task_disciplina
    FOREIGN KEY (disciplina_id) REFERENCES disciplinas(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ai_intervention_task_professor
    FOREIGN KEY (professor_id) REFERENCES usuarios(id) ON DELETE SET NULL,
  CONSTRAINT fk_ai_intervention_task_notification
    FOREIGN KEY (notification_id) REFERENCES notificacoes(id) ON DELETE SET NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Mantém compatibilidade se uma versão anterior desta migração já tiver criado a tabela.
ALTER TABLE ai_intervention_tasks
  MODIFY COLUMN status ENUM('open', 'in_progress', 'requires_review', 'completed')
  NOT NULL DEFAULT 'open';

CREATE TABLE IF NOT EXISTS ai_intervention_audit (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  plan_id CHAR(36) NOT NULL,
  actor_id INT NOT NULL,
  action VARCHAR(32) NOT NULL,
  details_json JSON NULL,
  request_id VARCHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_ai_intervention_audit_plan (plan_id, created_at),
  INDEX idx_ai_intervention_audit_actor (actor_id, created_at),
  CONSTRAINT fk_ai_intervention_audit_plan
    FOREIGN KEY (plan_id) REFERENCES ai_intervention_plans(id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_intervention_audit_actor
    FOREIGN KEY (actor_id) REFERENCES usuarios(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

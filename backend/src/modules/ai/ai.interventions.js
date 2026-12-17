const crypto = require('crypto');
const database = require('../../config/database');

const REQUIRED_TABLES = Object.freeze([
  'ai_intervention_plans',
  'ai_intervention_tasks',
  'ai_intervention_audit',
]);
const MAX_TASKS_PER_PLAN = 500;
const QUARTER_CODES = Object.freeze({
  1: { partial: '1PP', term: '1PT' },
  2: { partial: '2PP', term: '2PT' },
  3: { partial: '3PP', term: '3PT' },
});

function createError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function parseJson(value, fallback = null) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch (_) { return fallback; }
}

function normalizeQuarter(value) {
  const quarter = Number(value);
  if (!Number.isInteger(quarter) || !QUARTER_CODES[quarter]) {
    throw createError('Seleccione um trimestre válido (1, 2 ou 3).', 400, 'AI_INTERVENTION_INVALID_QUARTER');
  }
  return quarter;
}

function groupKey(group) {
  return [group.turma_id, group.disciplina_id, group.periodo_code].join(':');
}

function nextTaskStatus(currentStatus, remainingPending) {
  if (Number(remainingPending) === 0) return 'completed';
  if (currentStatus === 'requires_review') return 'requires_review';
  if (currentStatus === 'in_progress') return 'in_progress';
  return 'open';
}


function stableSnapshotPayload(trimestre, excludedTurmas, groups) {
  return {
    trimestre,
    excludedTurmas,
    groups: groups.map((group) => ({
      turma_id: group.turma_id,
      disciplina_id: group.disciplina_id,
      periodo_code: group.periodo_code,
      pending_students: group.pending_students,
      professor_count: group.professor_count,
      titular_count: group.titular_count,
      substituto_count: group.substituto_count,
      professores: group.professores,
      professor_id: group.professor_id,
      assignment_status: group.assignment_status,
    })),
  };
}

async function assertSchemaReady(executor) {
  const placeholders = REQUIRED_TABLES.map(() => '?').join(', ');
  const [rows] = await executor.query(
    `SELECT TABLE_NAME AS tableName
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${placeholders})`,
    REQUIRED_TABLES
  );
  const present = new Set(rows.map((row) => row.tableName));
  const missing = REQUIRED_TABLES.filter((name) => !present.has(name));
  if (missing.length) {
    throw createError(
      'A estrutura dos planos de intervenção ainda não foi instalada. Execute a migração 002_ai_interventions.sql.',
      503,
      'AI_INTERVENTIONS_MIGRATION_PENDING'
    );
  }
}

async function buildSnapshot(executor, quarterValue) {
  const trimestre = normalizeQuarter(quarterValue);
  const codes = QUARTER_CODES[trimestre];

  const [rows] = await executor.query(
    `SELECT
       t.id AS turma_id,
       t.nome AS turma,
       t.serie_classe AS classe,
       c.nome AS curso,
       d.id AS disciplina_id,
       d.nome AS disciplina,
       SUM(CASE WHEN COALESCE(e.has_partial, 0) = 0 THEN 1 ELSE 0 END) AS partial_pending,
       SUM(CASE WHEN COALESCE(e.has_term, 0) = 0 THEN 1 ELSE 0 END) AS term_pending,
       COALESCE(pa.professor_count, 0) AS professor_count,
       COALESCE(pa.titular_count, 0) AS titular_count,
       COALESCE(pa.substituto_count, 0) AS substituto_count,
       CASE
         WHEN COALESCE(pa.titular_count, 0) = 1 THEN pa.titular_id
         WHEN COALESCE(pa.titular_count, 0) = 0 AND COALESCE(pa.substituto_count, 0) = 1 THEN pa.substituto_id
         ELSE NULL
       END AS professor_id,
       CASE
         WHEN COALESCE(pa.titular_count, 0) = 1 THEN pa.titular_nome
         WHEN COALESCE(pa.titular_count, 0) = 0 AND COALESCE(pa.substituto_count, 0) = 1 THEN pa.substituto_nome
         ELSE NULL
       END AS professor,
       COALESCE(MAX(pa.professores), '') AS professores
     FROM matriculas m
     INNER JOIN alunos a ON a.id = m.aluno_id
     INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
     LEFT JOIN cursos c ON c.id = t.curso_id
     INNER JOIN disciplinas d
       ON d.ativo = 1
       AND t.serie_classe BETWEEN COALESCE(d.serie_min, 0) AND COALESCE(d.serie_max, 13)
       AND (d.curso_id = t.curso_id OR d.curso_id IS NULL)
     LEFT JOIN (
       SELECT matricula_id, disciplina_id,
              MAX(periodo = ?) AS has_partial,
              MAX(periodo = ?) AS has_term
       FROM notas
       WHERE periodo IN (?, ?)
       GROUP BY matricula_id, disciplina_id
     ) e ON e.matricula_id = m.id AND e.disciplina_id = d.id
     LEFT JOIN (
       SELECT tp.turma_id, tp.disciplina_id,
              COUNT(DISTINCT u.id) AS professor_count,
              COUNT(DISTINCT CASE
                WHEN COALESCE(tp.responsabilidade, 'titular') = 'titular' THEN u.id
              END) AS titular_count,
              MAX(CASE
                WHEN COALESCE(tp.responsabilidade, 'titular') = 'titular' THEN u.id
              END) AS titular_id,
              MAX(CASE
                WHEN COALESCE(tp.responsabilidade, 'titular') = 'titular' THEN u.nome
              END) AS titular_nome,
              COUNT(DISTINCT CASE
                WHEN tp.responsabilidade = 'substituto' THEN u.id
              END) AS substituto_count,
              MAX(CASE
                WHEN tp.responsabilidade = 'substituto' THEN u.id
              END) AS substituto_id,
              MAX(CASE
                WHEN tp.responsabilidade = 'substituto' THEN u.nome
              END) AS substituto_nome,
              GROUP_CONCAT(
                DISTINCT CONCAT(u.nome, ' (', COALESCE(tp.responsabilidade, 'titular'), ')')
                ORDER BY u.nome SEPARATOR ', '
              ) AS professores
       FROM turma_professores tp
       INNER JOIN usuarios u ON u.id = tp.professor_id
         AND u.role = 'professor' AND u.ativo = 1
       GROUP BY tp.turma_id, tp.disciplina_id
     ) pa ON pa.turma_id = t.id AND pa.disciplina_id = d.id
     WHERE m.status = 'ativa'
       AND m.ano_letivo = t.ano_letivo
       AND t.serie_classe BETWEEN 0 AND 13
       AND t.curso_id IS NOT NULL
     GROUP BY t.id, t.nome, t.serie_classe, c.nome, d.id, d.nome,
              pa.professor_count, pa.titular_count, pa.titular_id, pa.titular_nome,
              pa.substituto_count, pa.substituto_id, pa.substituto_nome
     ORDER BY t.serie_classe, t.nome, d.nome`,
    [codes.partial, codes.term, codes.partial, codes.term]
  );

  const [excludedRows] = await executor.query(
    `SELECT COUNT(DISTINCT t.id) AS total
     FROM turmas t
     INNER JOIN matriculas m ON m.turma_id = t.id
       AND m.status = 'ativa' AND m.ano_letivo = t.ano_letivo
     WHERE t.ativo = 1
       AND t.serie_classe BETWEEN 0 AND 13
       AND (
         t.curso_id IS NULL
         OR NOT EXISTS (
           SELECT 1 FROM disciplinas d
           WHERE d.ativo = 1
             AND t.serie_classe BETWEEN COALESCE(d.serie_min, 0) AND COALESCE(d.serie_max, 13)
             AND (d.curso_id = t.curso_id OR d.curso_id IS NULL)
         )
       )`
  );

  const groups = [];
  for (const row of rows) {
    const professorCount = Number(row.professor_count) || 0;
    const titularCount = Number(row.titular_count) || 0;
    const substitutoCount = Number(row.substituto_count) || 0;
    const professorId = row.professor_id == null ? null : Number(row.professor_id);
    const hasSingleTitular = titularCount === 1 && professorId != null;
    const hasSingleSubstitute = titularCount === 0 && substitutoCount === 1 && professorId != null;
    const assignmentStatus = hasSingleTitular || hasSingleSubstitute
      ? 'assigned'
      : professorCount === 0
        ? 'unassigned'
        : titularCount === 0 && substitutoCount === 0
          ? 'requires_review'
          : 'ambiguous';

    const base = {
      turma_id: Number(row.turma_id),
      turma: row.turma,
      classe: Number(row.classe),
      classe_label: Number(row.classe) === 0 ? 'Pré-escolar' : `${Number(row.classe)}.ª classe`,
      curso: row.curso || null,
      disciplina_id: Number(row.disciplina_id),
      disciplina: row.disciplina,
      trimestre,
      professor_count: professorCount,
      titular_count: titularCount,
      substituto_count: substitutoCount,
      professores: row.professores || '',
      professor_id: assignmentStatus === 'assigned' ? professorId : null,
      professor: assignmentStatus === 'assigned' ? row.professor : null,
      assignment_status: assignmentStatus,
      review_reason: assignmentStatus === 'unassigned'
        ? 'no_active_teacher'
        : assignmentStatus === 'requires_review'
          ? 'no_primary_teacher'
          : assignmentStatus === 'ambiguous'
          ? (titularCount > 1 ? 'multiple_primary_teachers' : 'multiple_substitutes')
          : null,
    };

    const partialPending = Number(row.partial_pending) || 0;
    const termPending = Number(row.term_pending) || 0;
    if (partialPending > 0) {
      groups.push({
        ...base,
        periodo_code: codes.partial,
        avaliacao: 'Parcial',
        pending_students: partialPending,
      });
    }
    if (termPending > 0) {
      groups.push({
        ...base,
        periodo_code: codes.term,
        avaliacao: 'Trimestral',
        pending_students: termPending,
      });
    }
  }

  groups.sort((a, b) =>
    a.turma_id - b.turma_id ||
    a.disciplina_id - b.disciplina_id ||
    a.periodo_code.localeCompare(b.periodo_code)
  );

  if (groups.length > MAX_TASKS_PER_PLAN) {
    throw createError(
      `O plano excede o limite de segurança de ${MAX_TASKS_PER_PLAN} tarefas. Restrinja a análise ou divida-a por trimestre.`,
      422,
      'AI_INTERVENTION_TOO_MANY_TASKS'
    );
  }

  const excludedTurmas = Number(excludedRows[0]?.total) || 0;
  const assignedGroups = groups.filter((group) => group.assignment_status === 'assigned');
  const reviewGroups = groups.filter((group) => group.assignment_status !== 'assigned');
  const teachersToNotify = new Set(assignedGroups.map((group) => group.professor_id));
  const summary = {
    trimestre,
    missingAssessments: groups.reduce((sum, group) => sum + group.pending_students, 0),
    taskCount: groups.length,
    assignedTasks: assignedGroups.length,
    tasksRequiringReview: reviewGroups.length,
    teachersToNotify: teachersToNotify.size,
    excludedTurmas,
  };
  const stablePayload = stableSnapshotPayload(trimestre, excludedTurmas, groups);
  const snapshotHash = crypto.createHash('sha256').update(JSON.stringify(stablePayload)).digest('hex');

  return {
    trimestre,
    summary,
    groups,
    snapshotHash,
    limitations: [
      'A análise considera apenas matrículas activas do ano lectivo associado à turma.',
      'Turmas sem curso associado ou sem disciplinas curriculares identificáveis são excluídas e exigem validação administrativa.',
      'Só são propostas tarefas para professores activos com atribuição inequívoca à turma e disciplina.',
      'A proposta não cria nem altera notas; cada professor deve registar apenas avaliações efectivamente realizadas.',
    ],
  };
}

function publicPlan(row, includeGroups = true) {
  if (!row) return null;
  const preview = parseJson(row.preview_json, {});
  const summary = parseJson(row.summary_json, {});
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    trimestre: Number(row.trimestre),
    summary,
    preview: includeGroups ? preview : undefined,
    createdBy: Number(row.created_by),
    approvedBy: row.approved_by == null ? null : Number(row.approved_by),
    createdAt: row.created_at,
    approvedAt: row.approved_at,
    executedAt: row.executed_at,
    verifiedAt: row.verified_at,
    verification: parseJson(row.verification_json, null),
  };
}

function createService({ db = database, uuid = crypto.randomUUID } = {}) {
  async function withTransaction(action) {
    const connection = await db.getConnection();
    try {
      await connection.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
      await connection.beginTransaction();
      const result = await action(connection);
      await connection.commit();
      return result;
    } catch (error) {
      try { await connection.rollback(); } catch (_) { /* preserve original error */ }
      throw error;
    } finally {
      connection.release();
    }
  }

  async function writeAudit(executor, { planId, actorId, action, details, requestId }) {
    await executor.query(
      `INSERT INTO ai_intervention_audit
       (plan_id, actor_id, action, details_json, request_id)
       VALUES (?, ?, ?, ?, ?)`,
      [planId, actorId, action, JSON.stringify(details || {}), requestId || null]
    );
  }

  async function readPlan(executor, planId, lock = false) {
    const [rows] = await executor.query(
      `SELECT id, type, status, trimestre, created_by, approved_by,
              snapshot_hash, snapshot_json, preview_json, summary_json,
              verification_json, created_at, approved_at, executed_at, verified_at
       FROM ai_intervention_plans WHERE id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [planId]
    );
    if (!rows[0]) throw createError('Plano de intervenção não encontrado.', 404, 'AI_INTERVENTION_NOT_FOUND');
    return rows[0];
  }

  async function getPlan(planId) {
    await assertSchemaReady(db);
    const plan = await readPlan(db, planId);
    const [tasks] = await db.query(
      `SELECT task.id, task.turma_id, t.nome AS turma, t.serie_classe AS classe,
              task.disciplina_id, d.nome AS disciplina, task.trimestre,
              task.periodo_code, task.professor_id, u.nome AS professor,
              task.professor_count, task.initial_pending_students,
              task.pending_students, task.status, task.notification_id,
              task.created_at, task.updated_at
       FROM ai_intervention_tasks task
       LEFT JOIN turmas t ON t.id = task.turma_id
       LEFT JOIN disciplinas d ON d.id = task.disciplina_id
       LEFT JOIN usuarios u ON u.id = task.professor_id
       WHERE task.plan_id = ?
       ORDER BY task.turma_id, task.disciplina_id, task.periodo_code`,
      [planId]
    );
    const [audit] = await db.query(
      `SELECT id, actor_id, action, details_json, request_id, created_at
       FROM ai_intervention_audit WHERE plan_id = ? ORDER BY created_at, id`,
      [planId]
    );
    return {
      ...publicPlan(plan),
      tasks: tasks.map((task) => ({
        ...task,
        id: Number(task.id),
        turma_id: Number(task.turma_id),
        disciplina_id: Number(task.disciplina_id),
        professor_id: task.professor_id == null ? null : Number(task.professor_id),
        professor_count: Number(task.professor_count),
        initial_pending_students: Number(task.initial_pending_students),
        pending_students: Number(task.pending_students),
        detailsStatus: task.status,
      })),
      audit: audit.map((entry) => ({
        ...entry,
        id: Number(entry.id),
        actor_id: Number(entry.actor_id),
        details: parseJson(entry.details_json, {}),
      })),
    };
  }

  async function listPlans(limitValue = 20) {
    await assertSchemaReady(db);
    const limit = Math.min(50, Math.max(1, Number.parseInt(limitValue, 10) || 20));
    const [rows] = await db.query(
      `SELECT id, type, status, trimestre, created_by, approved_by,
              snapshot_hash, snapshot_json, preview_json, summary_json,
              verification_json, created_at, approved_at, executed_at, verified_at
       FROM ai_intervention_plans ORDER BY created_at DESC LIMIT ?`,
      [limit]
    );
    return rows.map((row) => publicPlan(row, false));
  }

  async function previewMissingAssessments({ trimestre, actorId, requestId = null }) {
    await assertSchemaReady(db);
    const snapshot = await buildSnapshot(db, trimestre);
    if (snapshot.groups.length === 0) {
      return { plan: null, preview: snapshot };
    }

    const planId = uuid();
    await withTransaction(async (connection) => {
      await connection.query(
        `INSERT INTO ai_intervention_plans
         (id, type, status, trimestre, created_by, snapshot_hash,
          snapshot_json, preview_json, summary_json, request_id)
         VALUES (?, 'missing_assessments', 'pending_approval', ?, ?, ?, ?, ?, ?, ?)`,
        [
          planId,
          snapshot.trimestre,
          actorId,
          snapshot.snapshotHash,
          JSON.stringify(snapshot),
          JSON.stringify(snapshot),
          JSON.stringify(snapshot.summary),
          requestId,
        ]
      );
      await writeAudit(connection, {
        planId,
        actorId,
        action: 'preview_created',
        details: snapshot.summary,
        requestId,
      });
    });

    return { plan: await getPlan(planId), preview: snapshot };
  }

  async function approvePlan({ planId, actorId, confirmation, requestId = null }) {
    if (confirmation !== 'AUTORIZO') {
      throw createError('Para autorizar, confirme explicitamente com AUTORIZO.', 400, 'AI_INTERVENTION_CONFIRMATION_REQUIRED');
    }
    await assertSchemaReady(db);
    await withTransaction(async (connection) => {
      const plan = await readPlan(connection, planId, true);
      if (plan.status !== 'pending_approval') {
        throw createError('Este plano já não está pendente de autorização.', 409, 'AI_INTERVENTION_INVALID_STATE');
      }
      await connection.query(
        `UPDATE ai_intervention_plans
         SET status = 'approved', approved_by = ?, approved_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'pending_approval'`,
        [actorId, planId]
      );
      await writeAudit(connection, {
        planId,
        actorId,
        action: 'approved',
        details: { previousStatus: plan.status, nextStatus: 'approved' },
        requestId,
      });
    });
    return getPlan(planId);
  }

  async function rejectPlan({ planId, actorId, confirmation, requestId = null }) {
    if (confirmation !== 'REJEITO') {
      throw createError('Para rejeitar, confirme explicitamente com REJEITO.', 400, 'AI_INTERVENTION_CONFIRMATION_REQUIRED');
    }
    await assertSchemaReady(db);
    await withTransaction(async (connection) => {
      const plan = await readPlan(connection, planId, true);
      if (plan.status !== 'pending_approval') {
        throw createError('Só é possível rejeitar planos ainda pendentes de autorização.', 409, 'AI_INTERVENTION_INVALID_STATE');
      }
      await connection.query(
        `UPDATE ai_intervention_plans
         SET status = 'rejected'
         WHERE id = ? AND status = 'pending_approval'`,
        [planId]
      );
      await writeAudit(connection, {
        planId,
        actorId,
        action: 'rejected',
        details: { previousStatus: plan.status, nextStatus: 'rejected' },
        requestId,
      });
    });
    return getPlan(planId);
  }

  async function executePlan({ planId, actorId, confirmation, requestId = null }) {
    if (confirmation !== 'EXECUTAR') {
      throw createError('Para executar, confirme explicitamente com EXECUTAR.', 400, 'AI_INTERVENTION_CONFIRMATION_REQUIRED');
    }
    await assertSchemaReady(db);
    const result = await withTransaction(async (connection) => {
      const plan = await readPlan(connection, planId, true);
      if (plan.status !== 'approved') {
        throw createError('O plano tem de estar autorizado antes da execução.', 409, 'AI_INTERVENTION_INVALID_STATE');
      }

      const snapshot = await buildSnapshot(connection, plan.trimestre);
      if (snapshot.snapshotHash !== plan.snapshot_hash) {
        await connection.query(
          `UPDATE ai_intervention_plans SET status = 'stale' WHERE id = ? AND status = 'approved'`,
          [planId]
        );
        await writeAudit(connection, {
          planId,
          actorId,
          action: 'stale',
          details: {
            reason: 'academic_data_or_teacher_assignments_changed',
            previousHash: plan.snapshot_hash,
            currentHash: snapshot.snapshotHash,
          },
          requestId,
        });
        return { stale: true, status: 'stale' };
      }

      const preview = parseJson(plan.preview_json, {});
      const groups = Array.isArray(preview.groups) ? preview.groups : [];
      const tasksByTeacher = new Map();
      for (const group of groups) {
        if (group.assignment_status !== 'assigned' || !group.professor_id) continue;
        if (!tasksByTeacher.has(Number(group.professor_id))) tasksByTeacher.set(Number(group.professor_id), []);
        tasksByTeacher.get(Number(group.professor_id)).push(group);
      }

      const notificationByTeacher = new Map();
      for (const [teacherId, teacherGroups] of tasksByTeacher.entries()) {
        const pendingCount = teacherGroups.reduce((sum, group) => sum + Number(group.pending_students || 0), 0);
        const lines = teacherGroups.slice(0, 20).map((group) =>
          `• ${group.turma} / ${group.disciplina}: ${group.periodo_code} (${group.pending_students} registos)`
        );
        if (teacherGroups.length > 20) lines.push(`• Mais ${teacherGroups.length - 20} grupos no painel administrativo.`);
        const message = [
          `Foi preparada uma tarefa de regularização das avaliações do ${plan.trimestre}.º trimestre.`,
          `${pendingCount} registos de avaliação estão em falta nas turmas e disciplinas atribuídas a si.`,
          ...lines,
          'Consulte as pautas e registe apenas avaliações efectivamente realizadas. A IA não preenche nem altera notas.',
        ].join('\n');

        const [notification] = await connection.query(
          `INSERT INTO notificacoes (usuario_id, remetente_id, titulo, mensagem, tipo)
           VALUES (?, ?, ?, ?, 'ai_intervention')`,
          [teacherId, actorId, `Regularização de avaliações — ${plan.trimestre}.º trimestre`, message]
        );
        notificationByTeacher.set(teacherId, Number(notification.insertId));
      }

      const values = groups.map((group) => {
        const assigned = group.assignment_status === 'assigned' && group.professor_id;
        return [
          planId,
          group.turma_id,
          group.disciplina_id,
          group.trimestre,
          group.periodo_code,
          assigned ? group.professor_id : null,
          group.professor_count || 0,
          group.pending_students,
          group.pending_students,
          assigned ? 'open' : 'requires_review',
          assigned ? (notificationByTeacher.get(Number(group.professor_id)) || null) : null,
        ];
      });
      if (values.length) {
        await connection.query(
          `INSERT INTO ai_intervention_tasks
           (plan_id, turma_id, disciplina_id, trimestre, periodo_code, professor_id,
            professor_count, initial_pending_students, pending_students, status, notification_id)
           VALUES ?`,
          [values]
        );
      }

      const notificationCount = notificationByTeacher.size;
      await connection.query(
        `UPDATE ai_intervention_plans
         SET status = 'executed', executed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'approved'`,
        [planId]
      );
      await writeAudit(connection, {
        planId,
        actorId,
        action: 'executed',
        details: {
          taskCount: groups.length,
          assignedTasks: groups.filter((group) => group.assignment_status === 'assigned').length,
          tasksRequiringReview: groups.filter((group) => group.assignment_status !== 'assigned').length,
          notificationsCreated: notificationCount,
          gradesModified: 0,
        },
        requestId,
      });
      return {
        stale: false,
        status: 'executed',
        taskCount: groups.length,
        notificationsCreated: notificationCount,
      };
    });

    if (result.stale) return { ...(await getPlan(planId)), execution: result };
    return { ...(await getPlan(planId)), execution: result };
  }

  async function verifyPlan({ planId, actorId, requestId = null }) {
    await assertSchemaReady(db);
    await withTransaction(async (connection) => {
      const plan = await readPlan(connection, planId, true);
      if (plan.status !== 'executed') {
        throw createError('Só é possível verificar planos já executados.', 409, 'AI_INTERVENTION_INVALID_STATE');
      }
      const [tasks] = await connection.query(
        `SELECT id, turma_id, disciplina_id, periodo_code,
                initial_pending_students, status
         FROM ai_intervention_tasks WHERE plan_id = ? FOR UPDATE`,
        [planId]
      );
      const current = await buildSnapshot(connection, plan.trimestre);
      const currentByKey = new Map(current.groups.map((group) => [groupKey(group), group]));
      const plannedKeys = new Set();

      let baselinePending = 0;
      let remainingPending = 0;
      let completedTasks = 0;
      for (const task of tasks) {
        const key = groupKey(task);
        plannedKeys.add(key);
        const initial = Number(task.initial_pending_students) || 0;
        const remaining = Number(currentByKey.get(key)?.pending_students) || 0;
        baselinePending += initial;
        remainingPending += remaining;
        const nextStatus = nextTaskStatus(task.status, remaining);
        if (nextStatus === 'completed') completedTasks += 1;
        await connection.query(
          `UPDATE ai_intervention_tasks
           SET pending_students = ?, status = ?
           WHERE id = ?`,
          [remaining, nextStatus, task.id]
        );
      }

      const newGroups = current.groups.filter((group) => !plannedKeys.has(groupKey(group)));
      const verification = {
        checkedAt: new Date().toISOString(),
        baselinePendingAssessments: baselinePending,
        remainingPendingAssessmentsInPlannedGroups: remainingPending,
        netReduction: baselinePending - remainingPending,
        completedTasks,
        totalTasks: tasks.length,
        newPendingGroups: newGroups.length,
        excludedTurmas: current.summary.excludedTurmas,
        note: 'A redução é líquida por grupo turma/disciplina/período; não identifica individualmente cada aluno nem prova causalidade.',
      };
      await connection.query(
        `UPDATE ai_intervention_plans
         SET verification_json = ?, verified_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [JSON.stringify(verification), planId]
      );
      await writeAudit(connection, {
        planId,
        actorId,
        action: 'verified',
        details: verification,
        requestId,
      });
    });
    return getPlan(planId);
  }


  async function listTeacherTasks(professorId) {
    const safeProfessorId = Number(professorId);
    if (!Number.isInteger(safeProfessorId) || safeProfessorId <= 0) {
      throw createError('Professor inválido.', 400, 'AI_INTERVENTION_INVALID_PROFESSOR');
    }
    await assertSchemaReady(db);
    const [rows] = await db.query(
      'SELECT task.id, task.plan_id, task.turma_id, t.nome AS turma, ' +
      't.serie_classe AS classe, c.nome AS curso, task.disciplina_id, d.nome AS disciplina, ' +
      'task.trimestre, task.periodo_code, task.initial_pending_students, ' +
      'task.pending_students, task.status, task.created_at, task.updated_at, ' +
      'plan.executed_at ' +
      'FROM ai_intervention_tasks task ' +
      'INNER JOIN ai_intervention_plans plan ON plan.id = task.plan_id ' +
      'INNER JOIN turmas t ON t.id = task.turma_id ' +
      'LEFT JOIN cursos c ON c.id = t.curso_id ' +
      'INNER JOIN disciplinas d ON d.id = task.disciplina_id ' +
      'WHERE task.professor_id = ? AND plan.status = ? ' +
      "ORDER BY CASE task.status WHEN 'in_progress' THEN 0 WHEN 'open' THEN 1 ELSE 2 END, " +
      'task.trimestre DESC, t.serie_classe, t.nome, d.nome, task.periodo_code LIMIT 200',
      [safeProfessorId, 'executed']
    );
    return rows.map((task) => ({
      ...task,
      id: Number(task.id),
      turma_id: Number(task.turma_id),
      classe: Number(task.classe),
      disciplina_id: Number(task.disciplina_id),
      trimestre: Number(task.trimestre),
      initial_pending_students: Number(task.initial_pending_students),
      pending_students: Number(task.pending_students),
    }));
  }

  async function startTeacherTask({ taskId, professorId, requestId = null }) {
    const safeTaskId = Number(taskId);
    const safeProfessorId = Number(professorId);
    if (!Number.isInteger(safeTaskId) || safeTaskId <= 0 ||
        !Number.isInteger(safeProfessorId) || safeProfessorId <= 0) {
      throw createError('Tarefa ou professor inválido.', 400, 'AI_INTERVENTION_INVALID_TASK');
    }
    await assertSchemaReady(db);
    await withTransaction(async (connection) => {
      const [rows] = await connection.query(
        'SELECT task.id, task.plan_id, task.status, plan.status AS plan_status ' +
        'FROM ai_intervention_tasks task ' +
        'INNER JOIN ai_intervention_plans plan ON plan.id = task.plan_id ' +
        'WHERE task.id = ? AND task.professor_id = ? LIMIT 1 FOR UPDATE',
        [safeTaskId, safeProfessorId]
      );
      const task = rows[0];
      if (!task) {
        throw createError('Tarefa não encontrada ou não atribuída a este professor.', 404, 'AI_INTERVENTION_TASK_NOT_FOUND');
      }
      if (task.plan_status !== 'executed') {
        throw createError('A tarefa ainda não está disponível para tratamento.', 409, 'AI_INTERVENTION_TASK_NOT_AVAILABLE');
      }
      if (task.status === 'completed') {
        throw createError('Esta tarefa já foi concluída após verificação administrativa.', 409, 'AI_INTERVENTION_TASK_COMPLETED');
      }
      if (task.status === 'requires_review') {
        throw createError('Esta tarefa requer revisão administrativa antes de ser atribuída.', 409, 'AI_INTERVENTION_TASK_REQUIRES_REVIEW');
      }
      if (task.status === 'open') {
        await connection.query(
          "UPDATE ai_intervention_tasks SET status = 'in_progress' WHERE id = ? AND professor_id = ? AND status = 'open'",
          [safeTaskId, safeProfessorId]
        );
        await writeAudit(connection, {
          planId: task.plan_id,
          actorId: safeProfessorId,
          action: 'task_started',
          details: {
            taskId: safeTaskId,
            previousStatus: 'open',
            nextStatus: 'in_progress',
          },
          requestId,
        });
      }
    });
    return {
      startedTaskId: safeTaskId,
      tasks: await listTeacherTasks(safeProfessorId),
    };
  }

  return {
    previewMissingAssessments,
    approvePlan,
    rejectPlan,
    executePlan,
    verifyPlan,
    getPlan,
    listPlans,
    listTeacherTasks,
    startTeacherTask,
  };
}

const service = createService();

module.exports = {
  REQUIRED_TABLES,
  MAX_TASKS_PER_PLAN,
  QUARTER_CODES,
  normalizeQuarter,
  buildSnapshot,
  nextTaskStatus,
  createService,
  ...service,
};

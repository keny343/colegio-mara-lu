const {
  buildSnapshot,
  createService,
  normalizeQuarter,
  nextTaskStatus,
} = require('../../../src/modules/ai/ai.interventions');

function snapshotRows() {
  return [
    {
      turma_id: 2, turma: '10.ª A', classe: 10, curso: 'Informática',
      disciplina_id: 7, disciplina: 'Matemática',
      partial_pending: 3, term_pending: 1,
      professor_count: 2, titular_count: 1, substituto_count: 0, professor_id: 12, professor: 'Professor A',
      professores: 'Professor A (titular), Professor B (coadjuvante)',
    },
    {
      turma_id: 3, turma: '10.ª B', classe: 10, curso: 'Informática',
      disciplina_id: 7, disciplina: 'Matemática',
      partial_pending: 2, term_pending: 0,
      professor_count: 0, titular_count: 0, substituto_count: 0, professor_id: null, professor: null, professores: '',
    },
    {
      turma_id: 4, turma: '11.ª A', classe: 11, curso: 'Ciências',
      disciplina_id: 9, disciplina: 'Biologia',
      partial_pending: 1, term_pending: 1,
      professor_count: 2, titular_count: 2, substituto_count: 0, professor_id: null, professor: null,
      professores: 'Professor C (titular), Professor D (titular)',
    },
  ];
}

function snapshotExecutor(rows = snapshotRows(), excluded = 1) {
  return {
    query: jest.fn(async (sql, params) => {
      if (sql.includes('FROM matriculas m')) return [rows];
      if (sql.includes('COUNT(DISTINCT t.id)')) return [[{ total: excluded }]];
      throw new Error('Unexpected SQL in snapshot test.');
    }),
  };
}

describe('AI intervention plans', () => {
  test('aceita apenas trimestres 1, 2 e 3', () => {
    expect(normalizeQuarter('2')).toBe(2);
    let invalidQuarterError;
    try {
      normalizeQuarter(0);
    } catch (error) {
      invalidQuarterError = error;
    }
    expect(invalidQuarterError).toMatchObject({
      status: 400,
      code: 'AI_INTERVENTION_INVALID_QUARTER',
    });
  });

  test('aceita vários professores quando existe exactamente um titular e sinaliza titulares em falta ou duplicados', async () => {
    const executor = snapshotExecutor();
    const snapshot = await buildSnapshot(executor, 1);

    expect(snapshot.summary).toEqual({
      trimestre: 1,
      missingAssessments: 8,
      taskCount: 5,
      assignedTasks: 2,
      tasksRequiringReview: 3,
      teachersToNotify: 1,
      excludedTurmas: 1,
    });
    expect(snapshot.groups.find((group) => group.turma_id === 2 && group.periodo_code === '1PP'))
      .toMatchObject({
        pending_students: 3,
        professor_count: 2,
        titular_count: 1,
        professores: 'Professor A (titular), Professor B (coadjuvante)',
        assignment_status: 'assigned',
        professor_id: 12,
      });
    expect(snapshot.groups.find((group) => group.turma_id === 3))
      .toMatchObject({ assignment_status: 'unassigned', professor_id: null });
    expect(snapshot.groups.find((group) => group.turma_id === 4))
      .toMatchObject({ assignment_status: 'ambiguous', review_reason: 'multiple_primary_teachers' });
    expect(snapshot.limitations.some((item) => item.includes('não cria nem altera notas'))).toBe(true);
    expect(executor.query).toHaveBeenCalledTimes(2);
    expect(executor.query.mock.calls[0][1]).toEqual(['1PP', '1PT', '1PP', '1PT']);
  });

  test('exige revisão quando existem apenas coadjuvantes e nenhum titular', async () => {
    const rows = [{
      turma_id: 5, turma: '12.ª A', classe: 12, curso: 'Informática',
      disciplina_id: 7, disciplina: 'Matemática',
      partial_pending: 1, term_pending: 0,
      professor_count: 1, titular_count: 0, substituto_count: 0, professor_id: null, professor: null,
      professores: 'Professor B (coadjuvante)',
    }];
    const snapshot = await buildSnapshot(snapshotExecutor(rows, 0), 1);
    expect(snapshot.groups[0]).toMatchObject({
      assignment_status: 'requires_review',
      review_reason: 'no_primary_teacher',
      professor_id: null,
    });
  });

  test('usa o único substituto como responsável quando não existe titular activo', async () => {
    const rows = [{
      turma_id: 6, turma: '12.ª B', classe: 12, curso: 'Informática',
      disciplina_id: 7, disciplina: 'Matemática',
      partial_pending: 1, term_pending: 0,
      professor_count: 1, titular_count: 0, substituto_count: 1,
      professor_id: 18, professor: 'Professor Substituto',
      professores: 'Professor Substituto (substituto)',
    }];
    const snapshot = await buildSnapshot(snapshotExecutor(rows, 0), 1);
    expect(snapshot.groups[0]).toMatchObject({
      assignment_status: 'assigned',
      professor_id: 18,
      professor: 'Professor Substituto',
    });
  });

  test('o hash muda quando a contagem de pendências muda', async () => {
    const baseline = await buildSnapshot(snapshotExecutor(snapshotRows(), 1), 1);
    const changed = snapshotRows();
    changed[0].partial_pending = 2;
    const updated = await buildSnapshot(snapshotExecutor(changed, 1), 1);
    expect(updated.snapshotHash).not.toBe(baseline.snapshotHash);
  });

  test('recusa autorização sem a palavra de confirmação explícita', async () => {
    const service = createService({ db: {} });
    await expect(service.approvePlan({
      planId: 'plan-1', actorId: 1, confirmation: 'sim',
    })).rejects.toMatchObject({
      status: 400, code: 'AI_INTERVENTION_CONFIRMATION_REQUIRED',
    });
  });

  test('recusa execução sem confirmação explícita', async () => {
    const service = createService({ db: {} });
    await expect(service.executePlan({
      planId: 'plan-1', actorId: 1, confirmation: 'confirmo',
    })).rejects.toMatchObject({
      status: 400, code: 'AI_INTERVENTION_CONFIRMATION_REQUIRED',
    });
  });

  test('preserva o estado Em análise até à verificação administrativa', () => {
    expect(nextTaskStatus('open', 4)).toBe('open');
    expect(nextTaskStatus('in_progress', 4)).toBe('in_progress');
    expect(nextTaskStatus('requires_review', 4)).toBe('requires_review');
    expect(nextTaskStatus('in_progress', 0)).toBe('completed');
  });

  test('lista apenas tarefas atribuídas ao professor autenticado', async () => {
    const taskRow = {
      id: 14, plan_id: 'plan-1', turma_id: 2, turma: '10.ª A',
      classe: 10, curso: 'Informática', disciplina_id: 7,
      disciplina: 'Matemática', trimestre: 1, periodo_code: '1PP',
      initial_pending_students: 4, pending_students: 4,
      status: 'open', executed_at: '2026-12-13 10:00:00',
    };
    const requiredTables = [
      'ai_intervention_plans',
      'ai_intervention_tasks',
      'ai_intervention_audit',
    ];
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce([requiredTables.map((tableName) => ({ tableName }))])
        .mockResolvedValueOnce([[taskRow]]),
    };
    const service = createService({ db });

    const tasks = await service.listTeacherTasks(12);

    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      id: 14,
      turma: '10.ª A',
      status: 'open',
      pending_students: 4,
    });
    expect(db.query.mock.calls[1][0]).toContain('WHERE task.professor_id = ?');
    expect(db.query.mock.calls[1][1]).toEqual([12, 'executed']);
  });

  test('o professor só pode iniciar uma tarefa que lhe esteja atribuída', async () => {
    const requiredTables = [
      'ai_intervention_plans',
      'ai_intervention_tasks',
      'ai_intervention_audit',
    ];
    const connection = {
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT task.id')) return [[]];
        return [{ affectedRows: 0 }];
      }),
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
    };
    const db = {
      query: jest.fn().mockResolvedValue([[...requiredTables.map((tableName) => ({ tableName }))]]),
      getConnection: jest.fn().mockResolvedValue(connection),
    };
    const service = createService({ db });

    await expect(service.startTeacherTask({
      taskId: 14,
      professorId: 99,
    })).rejects.toMatchObject({
      status: 404,
      code: 'AI_INTERVENTION_TASK_NOT_FOUND',
    });

    expect(connection.beginTransaction).toHaveBeenCalledTimes(1);
    expect(connection.rollback).toHaveBeenCalledTimes(1);
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.query.mock.calls.some(([sql]) => sql.includes('UPDATE ai_intervention_tasks'))).toBe(false);
    expect(connection.query.mock.calls.find(([sql]) => sql.includes('SELECT task.id'))[1]).toEqual([14, 99]);
  });

  test('inicia uma tarefa atribuída e regista a acção na auditoria', async () => {
    const requiredTables = [
      'ai_intervention_plans',
      'ai_intervention_tasks',
      'ai_intervention_audit',
    ];
    const connection = {
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT task.id')) {
          return [[{ id: 14, plan_id: 'plan-1', status: 'open', plan_status: 'executed' }]];
        }
        return [{ affectedRows: 1, insertId: 1 }];
      }),
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
    };
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce([[...requiredTables.map((tableName) => ({ tableName }))]])
        .mockResolvedValueOnce([[...requiredTables.map((tableName) => ({ tableName }))]])
        .mockResolvedValueOnce([[
          {
            id: 14, plan_id: 'plan-1', turma_id: 2, turma: '10.ª A',
            classe: 10, curso: 'Informática', disciplina_id: 7,
            disciplina: 'Matemática', trimestre: 1, periodo_code: '1PP',
            initial_pending_students: 4, pending_students: 4,
            status: 'in_progress', executed_at: '2026-12-13 10:00:00',
          },
        ]]),
      getConnection: jest.fn().mockResolvedValue(connection),
    };
    const service = createService({ db });
    const result = await service.startTeacherTask({
      taskId: 14,
      professorId: 12,
      requestId: 'request-14',
    });

    expect(result.startedTaskId).toBe(14);
    expect(result.tasks[0].status).toBe('in_progress');
    expect(connection.query).toHaveBeenCalledWith(
      'SET TRANSACTION ISOLATION LEVEL SERIALIZABLE'
    );
    expect(connection.commit).toHaveBeenCalledTimes(1);
    expect(connection.rollback).not.toHaveBeenCalled();
    expect(connection.query.mock.calls.some(([sql, params]) =>
      sql.includes('UPDATE ai_intervention_tasks') &&
      params[0] === 14 && params[1] === 12
    )).toBe(true);
    const auditCall = connection.query.mock.calls.find(([sql]) => sql.includes('INSERT INTO ai_intervention_audit'));
    expect(auditCall[1]).toEqual([
      'plan-1',
      12,
      'task_started',
      JSON.stringify({ taskId: 14, previousStatus: 'open', nextStatus: 'in_progress' }),
      'request-14',
    ]);
  });
});

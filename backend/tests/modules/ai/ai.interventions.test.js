const {
  buildSnapshot,
  createService,
  normalizeQuarter,
} = require('../../../src/modules/ai/ai.interventions');

function snapshotRows() {
  return [
    {
      turma_id: 2, turma: '10.ª A', classe: 10, curso: 'Informática',
      disciplina_id: 7, disciplina: 'Matemática',
      partial_pending: 3, term_pending: 1,
      professor_count: 1, professor_id: 12, professor: 'Professor A',
    },
    {
      turma_id: 3, turma: '10.ª B', classe: 10, curso: 'Informática',
      disciplina_id: 7, disciplina: 'Matemática',
      partial_pending: 2, term_pending: 0,
      professor_count: 0, professor_id: null, professor: null,
    },
    {
      turma_id: 4, turma: '11.ª A', classe: 11, curso: 'Ciências',
      disciplina_id: 9, disciplina: 'Biologia',
      partial_pending: 1, term_pending: 1,
      professor_count: 2, professor_id: null, professor: null,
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

  test('constrói tarefas por avaliação em falta e sinaliza atribuições ambíguas', async () => {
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
      .toMatchObject({ pending_students: 3, assignment_status: 'assigned', professor_id: 12 });
    expect(snapshot.groups.find((group) => group.turma_id === 3))
      .toMatchObject({ assignment_status: 'unassigned', professor_id: null });
    expect(snapshot.groups.find((group) => group.turma_id === 4))
      .toMatchObject({ assignment_status: 'ambiguous', review_reason: 'multiple_active_teachers' });
    expect(snapshot.limitations.some((item) => item.includes('não cria nem altera notas'))).toBe(true);
    expect(executor.query).toHaveBeenCalledTimes(2);
    expect(executor.query.mock.calls[0][1]).toEqual(['1PP', '1PT', '1PP', '1PT']);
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
});

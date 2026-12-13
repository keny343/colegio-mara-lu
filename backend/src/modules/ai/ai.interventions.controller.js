const aiInterventions = require('./ai.interventions');

function statusOf(error) {
  return Number.isInteger(error.status) ? error.status : 500;
}

function publicErrorMessage(error, status) {
  return status >= 500
    ? 'Não foi possível processar o plano de intervenção.'
    : error.message;
}

function handler(action, successStatus = 200) {
  return async (req, res) => {
    try {
      const data = await action(req);
      const status = data && data.status === 'stale'
        ? 409
        : data && data.plan === null && successStatus === 201 ? 200 : successStatus;
      return res.status(status).json({
        success: status !== 409,
        ...(status === 409 ? {
          message: 'Os dados académicos ou as atribuições docentes mudaram. Crie uma nova pré-visualização antes de executar.',
          code: 'AI_INTERVENTION_STALE',
        } : {}),
        data,
        requestId: req.requestId || null,
      });
    } catch (error) {
      const status = statusOf(error);
      if (status >= 500) {
        console.error('[AI interventions] Falha:', error.code || error.message);
      }
      return res.status(status).json({
        success: false,
        message: publicErrorMessage(error, status),
        code: error.code || undefined,
        requestId: req.requestId || null,
      });
    }
  };
}

const listPlans = handler((req) => aiInterventions.listPlans(req.query.limit));
const previewMissingAssessments = handler((req) => aiInterventions.previewMissingAssessments({
  trimestre: req.body && req.body.trimestre,
  actorId: req.user.id,
  requestId: req.requestId || null,
}), 201);
const getPlan = handler((req) => aiInterventions.getPlan(req.params.planId));
const approvePlan = handler((req) => aiInterventions.approvePlan({
  planId: req.params.planId,
  actorId: req.user.id,
  confirmation: req.body && req.body.confirmation,
  requestId: req.requestId || null,
}));
const rejectPlan = handler((req) => aiInterventions.rejectPlan({
  planId: req.params.planId,
  actorId: req.user.id,
  confirmation: req.body && req.body.confirmation,
  requestId: req.requestId || null,
}));
const executePlan = handler((req) => aiInterventions.executePlan({
  planId: req.params.planId,
  actorId: req.user.id,
  confirmation: req.body && req.body.confirmation,
  requestId: req.requestId || null,
}));
const verifyPlan = handler((req) => aiInterventions.verifyPlan({
  planId: req.params.planId,
  actorId: req.user.id,
  requestId: req.requestId || null,
}));
const listProfessorTasks = handler((req) => aiInterventions.listTeacherTasks({
  professorId: req.user.id,
}));
const startProfessorTask = handler((req) => aiInterventions.startTeacherTask({
  taskId: req.params.taskId,
  professorId: req.user.id,
  requestId: req.requestId || null,
}));

module.exports = {
  listPlans,
  previewMissingAssessments,
  getPlan,
  approvePlan,
  rejectPlan,
  executePlan,
  verifyPlan,
  listProfessorTasks,
  startProfessorTask,
};

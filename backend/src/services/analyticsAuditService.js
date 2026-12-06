const analyticsDb = require('../config/analyticsDatabase');

async function getConnectionInfo() {
  const [rows] = await analyticsDb.query(
    'SELECT DATABASE() AS databaseName, VERSION() AS mysqlVersion'
  );
  const info = rows[0] || {};
  if (info.databaseName !== 'defaultdb') {
    const error = new Error('A ligação analítica não está direccionada para defaultdb.');
    error.code = 'ANALYTICS_WRONG_DATABASE';
    throw error;
  }
  return {
    database: info.databaseName,
    mysqlVersion: info.mysqlVersion,
    access: 'read-only',
  };
}

async function getPeriods() {
  const [rows] = await analyticsDb.query(
    'SELECT periodo, COUNT(*) AS quantidade, ' +
    'COUNT(DISTINCT disciplina_id) AS disciplinas, ' +
    'COUNT(DISTINCT matricula_id) AS matriculas, ' +
    'COUNT(DISTINCT professor_id) AS professores, ' +
    'ROUND(AVG(nota), 2) AS media, MIN(nota) AS menor_nota, ' +
    'MAX(nota) AS maior_nota FROM notas GROUP BY periodo ORDER BY periodo'
  );
  return rows;
}

async function getEvaluationConfig() {
  const [rows] = await analyticsDb.query(
    'SELECT ca.id, ca.serie_classe, ca.curso_id, c.nome AS curso, ' +
    'ca.exame_nacional, ca.defesa_final FROM config_avaliacao ca ' +
    'LEFT JOIN cursos c ON c.id = ca.curso_id ' +
    'ORDER BY ca.serie_classe, ca.curso_id'
  );
  return rows;
}

async function getSampleNotes(limit = 30) {
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 30));
  const [rows] = await analyticsDb.query(
    'SELECT matricula_id, disciplina_id, periodo, nota, professor_id ' +
    'FROM notas ORDER BY matricula_id, disciplina_id, ' +
    "FIELD(periodo, '1PP', '1PT', '2PP', '2PT', '3PP', '3PT') " +
    'LIMIT ' + safeLimit
  );
  return rows;
}

module.exports = { getConnectionInfo, getPeriods, getEvaluationConfig, getSampleNotes };

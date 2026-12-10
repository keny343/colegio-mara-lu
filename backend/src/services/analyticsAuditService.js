const analyticsDb = require('../config/analyticsDatabase');

const ANALYTICS_DATABASE = 'defaultdb';
const ALLOWED_PRIVILEGES = new Set(['SELECT', 'USAGE']);
// O Aiven usa sql_mode ANSI: SHOW GRANTS devolve identificadores com aspas duplas.
const ROLE_PATTERN = /^(?:`[^`]+`|"[^"]+")@(?:`[^`]+`|"[^"]+")$/;
const ROLE_GRANT_PATTERN = /^GRANT\s+[`"][^`"]+[`"](?:@[`"][^`"]*[`"])?(?:\s*,\s*[`"][^`"]+[`"](?:@[`"][^`"]*[`"])?)*\s+TO\s+/i;

function stripQuotes(value) {
  return String(value || '').replace(/[`"]/g, '').trim();
}

// Divide a lista de privilégios de um GRANT respeitando parênteses (privilégios por coluna).
function splitPrivileges(list) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const char of list) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Analisa as linhas de SHOW GRANTS. Só é "verified" quando todos os privilégios
 * são SELECT/USAGE, sem GRANT OPTION e com SELECT limitado a defaultdb.
 */
function analyzeGrants(grantLines) {
  const violations = [];
  const grants = [];
  let selectScopes = 0;

  for (const line of grantLines) {
    const text = String(line || '').trim();
    // Revogações parciais (REVOKE ... ON esquema.*) só retiram privilégios: não alargam o acesso.
    if (/^REVOKE\s/i.test(text)) continue;
    const match = text.match(/^GRANT\s+([\s\S]+?)\s+ON\s+([\s\S]+?)\s+TO\s+/i);
    if (!match) {
      if (ROLE_GRANT_PATTERN.test(text)) {
        violations.push('ROLE_GRANT_NOT_EXPANDED');
      } else {
        violations.push('UNPARSEABLE_GRANT');
      }
      continue;
    }

    const privileges = splitPrivileges(match[1]).map((item) =>
      item.replace(/\s*\([^)]*\)/g, '').trim().toUpperCase()
    );
    const scope = match[2].trim();
    const scopeClean = stripQuotes(scope);
    grants.push({ privileges, scope: scopeClean });

    if (/\bWITH\s+GRANT\s+OPTION\b/i.test(text)) violations.push('GRANT_OPTION');
    for (const privilege of privileges) {
      if (!ALLOWED_PRIVILEGES.has(privilege)) violations.push(`PRIVILEGE_${privilege.replace(/\s+/g, '_')}`);
    }

    if (privileges.includes('SELECT')) {
      const database = scopeClean.split('.')[0];
      if (scopeClean === '*.*') violations.push('GLOBAL_SELECT');
      else if (database !== ANALYTICS_DATABASE) violations.push('SELECT_OTHER_DATABASE');
      else selectScopes += 1;
    }
  }

  if (!selectScopes && !violations.length) violations.push('NO_SELECT_ON_DEFAULTDB');

  const unique = Array.from(new Set(violations));
  const unverifiable = unique.filter((v) => v === 'UNPARSEABLE_GRANT' || v === 'ROLE_GRANT_NOT_EXPANDED');
  let status = 'verified';
  if (unique.some((v) => !unverifiable.includes(v))) status = 'insecure';
  else if (unverifiable.length) status = 'unverified';

  return { status, grants, violations: unique };
}

/**
 * Verifica os privilégios efectivos da conta autenticada (SHOW GRANTS, incluindo roles activos).
 * Qualquer falha na verificação resulta em "unverified" - nunca em "read-only".
 * `run` permite executar as consultas numa ligação específica (usado pelo diagnóstico).
 */
async function verifyPrivileges(run = (sql) => analyticsDb.query(sql)) {
  try {
    const [[roleRow]] = await run('SELECT CURRENT_ROLE() AS roles');
    const rolesRaw = roleRow && roleRow.roles ? String(roleRow.roles) : '';
    const roles = rolesRaw && rolesRaw.toUpperCase() !== 'NONE'
      ? rolesRaw.split(',').map((item) => item.trim())
      : [];

    let sql = 'SHOW GRANTS FOR CURRENT_USER()';
    if (roles.length) {
      if (!roles.every((role) => ROLE_PATTERN.test(role))) {
        return { status: 'unverified', grants: [], violations: ['ROLE_NAME_UNSUPPORTED'] };
      }
      sql += ` USING ${roles.join(', ')}`;
    }

    const [rows] = await run(sql);
    const lines = (rows || []).map((row) => Object.values(row)[0]);
    return analyzeGrants(lines);
  } catch (error) {
    return { status: 'unverified', grants: [], violations: ['GRANTS_CHECK_FAILED'] };
  }
}

async function getConnectionInfo() {
  const [rows] = await analyticsDb.query(
    'SELECT DATABASE() AS databaseName, VERSION() AS mysqlVersion, CURRENT_USER() AS currentUser'
  );
  const info = rows[0] || {};
  if (info.databaseName !== ANALYTICS_DATABASE) {
    const error = new Error('A ligação analítica não está direccionada para defaultdb.');
    error.code = 'ANALYTICS_WRONG_DATABASE';
    throw error;
  }

  const account = stripQuotes(String(info.currentUser || '').split('@')[0]);
  const privileges = await verifyPrivileges();
  return {
    database: info.databaseName,
    mysqlVersion: info.mysqlVersion,
    account,
    // "read-only" só é afirmado quando SHOW GRANTS comprova apenas SELECT em defaultdb.
    access: privileges.status === 'verified' ? 'read-only' : privileges.status,
    privileges: {
      status: privileges.status,
      violations: privileges.violations,
      grants: privileges.grants,
    },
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

module.exports = {
  analyzeGrants,
  verifyPrivileges,
  getConnectionInfo,
  getPeriods,
  getEvaluationConfig,
  getSampleNotes,
};
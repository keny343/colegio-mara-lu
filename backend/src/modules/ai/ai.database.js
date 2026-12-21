const analyticsDb = require('../../config/analyticsDatabase');

const MAX_ROWS = 100;
const QUERY_TIMEOUT_MS = 10000;
const SENSITIVE_IDENTIFIER = /(?:password|passwd|senha|token|secret|segredo|hash|credential|credencial|api[_-]?key|jwt|private[_-]?key)/i;
const FORBIDDEN_SQL = /\b(?:INSERT|UPDATE|DELETE|REPLACE|UPSERT|CREATE|ALTER|DROP|TRUNCATE|RENAME|GRANT|REVOKE|CALL|DO|HANDLER|LOAD_FILE|INTO|OUTFILE|DUMPFILE|SLEEP|BENCHMARK|GET_LOCK|RELEASE_LOCK|LOCK|UNLOCK|FOR\s+UPDATE|PROCEDURE|UNION|INTERSECT|EXCEPT)\b/i;
const FORBIDDEN_CTE = /\bWITH\b/i;

function normalizeIdentifier(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-PT');
}

async function getDatabaseSchema() {
  if (!analyticsDb.isConfigured()) {
    const error = new Error('A ligação analítica de leitura ainda não está configurada.');
    error.code = 'ANALYTICS_DB_NOT_CONFIGURED';
    throw error;
  }

  const [databaseRows] = await analyticsDb.query('SELECT DATABASE() AS databaseName');
  if (!databaseRows[0] || databaseRows[0].databaseName !== 'defaultdb') {
    const error = new Error('A ligação de leitura não está direccionada para defaultdb.');
    error.code = 'ANALYTICS_WRONG_DATABASE';
    throw error;
  }

  const [columns] = await analyticsDb.query(
    `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName,
            COLUMN_TYPE AS columnType, IS_NULLABLE AS isNullable,
            COLUMN_KEY AS columnKey, ORDINAL_POSITION AS ordinalPosition
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
     ORDER BY TABLE_NAME, ORDINAL_POSITION`
  );

  const [foreignKeys] = await analyticsDb.query(
    `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName,
            REFERENCED_TABLE_NAME AS referencedTable,
            REFERENCED_COLUMN_NAME AS referencedColumn
     FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE()
       AND REFERENCED_TABLE_NAME IS NOT NULL
     ORDER BY TABLE_NAME, COLUMN_NAME`
  );

  const tables = new Map();
  for (const column of columns) {
    if (SENSITIVE_IDENTIFIER.test(column.columnName)) continue;
    if (!tables.has(column.tableName)) tables.set(column.tableName, []);
    tables.get(column.tableName).push({
      name: column.columnName,
      type: column.columnType,
      nullable: column.isNullable === 'YES',
      key: column.columnKey || null,
    });
  }

  const relations = foreignKeys
    .filter((item) =>
      tables.has(item.tableName) &&
      tables.has(item.referencedTable) &&
      !SENSITIVE_IDENTIFIER.test(item.columnName) &&
      !SENSITIVE_IDENTIFIER.test(item.referencedColumn)
    )
    .map((item) => ({
      from: `${item.tableName}.${item.columnName}`,
      to: `${item.referencedTable}.${item.referencedColumn}`,
    }));

  return {
    database: 'defaultdb',
    tables: Array.from(tables.entries()).map(([name, fields]) => ({ name, fields })),
    relations,
  };
}

function validateReadOnlySql(sql, schema) {
  if (typeof sql !== 'string' || !sql.trim()) {
    throw new Error('O modelo não produziu uma consulta SQL.');
  }

  let statement = sql.trim();
  if (statement.length > 10000) throw new Error('A consulta SQL excede o tamanho permitido.');
  if (!/^SELECT\b/i.test(statement)) throw new Error('Apenas consultas SELECT são permitidas.');
  if (/[;#]|--|\/\*|\*\//.test(statement)) {
    throw new Error('A consulta contém separadores ou comentários não permitidos.');
  }
  if (FORBIDDEN_SQL.test(statement) || FORBIDDEN_CTE.test(statement)) {
    throw new Error('A consulta contém uma operação ou função não permitida.');
  }
  if (SENSITIVE_IDENTIFIER.test(statement)) throw new Error('A consulta tentou aceder a um campo sensível.');
  if (/\b(?:INFORMATION_SCHEMA|PERFORMANCE_SCHEMA|MYSQL|SYS)\s*\./i.test(statement)) {
    throw new Error('A consulta não pode aceder a esquemas internos do MySQL.');
  }

  const allowedTables = new Set(schema.tables.map((table) => table.name.toLocaleLowerCase('pt-PT')));
  const references = [];
  const tablePattern = /\b(?:FROM|JOIN)\s+(?!\s*\()((?:`[^`]+`|[a-zA-Z0-9_]+)(?:\.(?:`[^`]+`|[a-zA-Z0-9_]+))?)/gi;
  let match;
  while ((match = tablePattern.exec(statement)) !== null) {
    const raw = match[1].replace(/`/g, '');
    const parts = raw.split('.');
    if (parts.length === 2 && parts[0].toLocaleLowerCase('pt-PT') !== 'defaultdb') {
      throw new Error('A consulta tentou aceder a outra base de dados.');
    }
    const tableName = parts[parts.length - 1].toLocaleLowerCase('pt-PT');
    if (!allowedTables.has(tableName)) {
      throw new Error(`A tabela "${tableName}" não pertence ao esquema autorizado.`);
    }
    references.push(tableName);
  }

  if (references.length === 0) throw new Error('A consulta não referencia tabelas autorizadas.');

  const limitMatch = statement.match(/\bLIMIT\s+(\d+)(?:\s*,\s*(\d+))?/i);
  if (!limitMatch) {
    statement += ` LIMIT ${MAX_ROWS}`;
  } else if (limitMatch[2] !== undefined) {
    const offset = Number(limitMatch[1]);
    const count = Number(limitMatch[2]);
    if (!Number.isSafeInteger(offset) || offset > 10000) throw new Error('O deslocamento máximo permitido é 10000.');
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('O limite da consulta é inválido.');
    if (count > MAX_ROWS) {
      statement = statement.replace(limitMatch[0], `LIMIT ${offset}, ${MAX_ROWS}`);
    }
  } else {
    const count = Number(limitMatch[1]);
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('O limite da consulta é inválido.');
    if (count > MAX_ROWS) statement = statement.replace(limitMatch[0], `LIMIT ${MAX_ROWS}`);
  }

  return statement;
}

function redactSensitiveFields(rows) {
  return rows.map((row) => {
    const safe = {};
    for (const [key, value] of Object.entries(row || {})) {
      if (!SENSITIVE_IDENTIFIER.test(key)) safe[key] = value;
    }
    return safe;
  });
}

async function executeReadOnlySql(sql, schema) {
  const safeSql = validateReadOnlySql(sql, schema);
  // EXPLAIN valida a estrutura sem executar a consulta de dados.
  await analyticsDb.query({ sql: `EXPLAIN ${safeSql}`, timeout: QUERY_TIMEOUT_MS });
  const [rows] = await analyticsDb.query({ sql: safeSql, timeout: QUERY_TIMEOUT_MS });
  return {
    sql: safeSql,
    rowCount: rows.length,
    rows: redactSensitiveFields(rows).slice(0, MAX_ROWS),
  };
}

const COUNT_TABLE_ALIASES = Object.freeze([
  { table: 'alunos', aliases: ['aluno', 'alunos', 'estudante', 'estudantes'] },
  { table: 'usuarios', aliases: ['professor', 'professores', 'docente', 'docentes'], role: 'professor' },
  { table: 'usuarios', aliases: ['utilizador', 'utilizadores', 'usuario', 'usuarios'] },
  { table: 'cursos', aliases: ['curso', 'cursos'] },
  { table: 'turmas', aliases: ['turma', 'turmas'] },
  { table: 'disciplinas', aliases: ['disciplina', 'disciplinas', 'cadeira', 'cadeiras'] },
  { table: 'matriculas', aliases: ['matricula', 'matriculas'] },
  { table: 'inscricoes', aliases: ['inscricao', 'inscricoes', 'candidatura', 'candidaturas'] },
  { table: 'notas', aliases: ['nota', 'notas', 'avaliacao', 'avaliacoes'] },
  { table: 'faltas', aliases: ['falta', 'faltas', 'ausencia', 'ausencias'] },
  { table: 'documentos', aliases: ['documento', 'documentos'] },
  { table: 'notificacoes', aliases: ['notificacao', 'notificacoes'] },
]);

async function countTableFromQuestion(question, schema) {
  const normalizedQuestion = normalizeIdentifier(question);
  const countPatterns = [
    /\b(?:quantos|quantas)\s+([a-z0-9_]+)/g,
    /\b(?:total|numero|quantidade)\s+de\s+([a-z0-9_]+)/g,
  ];
  const matches = [];
  for (const pattern of countPatterns) {
    for (const match of normalizedQuestion.matchAll(pattern)) {
      matches.push({ index: match.index, full: match[0], entity: match[1] });
    }
  }
  // Não devolver uma contagem parcial quando a pergunta pede várias entidades.
  if (matches.length > 1) return null;
  const simpleCount = matches[0] || null;
  if (!simpleCount) return null;

  const tail = normalizedQuestion.slice(simpleCount.index + simpleCount.full.length);
  if (/\b(por|cada|media|distribuicao|percentagem|percentual|taxa|ativos?|inativos?|pendentes?|aprovados?|reprovados?|classe|curso|turma|periodo|trimestre)\b/.test(tail)) {
    return null;
  }

  const alias = COUNT_TABLE_ALIASES.find((item) => item.aliases.includes(simpleCount.entity));
  const tableName = alias ? alias.table : simpleCount.entity;
  const table = schema.tables.find((item) =>
    normalizeIdentifier(item.name) === normalizeIdentifier(tableName)
  );
  if (!table) return null;

  // Se a frase inclui outra entidade, evita escolher um total arbitrário.
  const tailWords = tail.split(/\s+/);
  const asksForAnotherEntity = COUNT_TABLE_ALIASES.some((item) =>
    item.table !== table.name && item.aliases.some((name) => tailWords.includes(name))
  );
  if (asksForAnotherEntity) return null;

  let whereClause = '';
  if (alias && alias.role) {
    const hasRoleColumn = table.fields.some((field) => normalizeIdentifier(field.name) === 'role');
    if (!hasRoleColumn) return null;
    whereClause = " WHERE \`role\` = '" + alias.role + "'";
  }

  const result = await executeReadOnlySql(
    'SELECT COUNT(*) AS total FROM \`' + table.name + '\`' + whereClause,
    schema
  );
  return {
    table: table.name,
    role: alias && alias.role ? alias.role : null,
    total: Number(result.rows[0] && result.rows[0].total) || 0,
  };
}

module.exports = {
  MAX_ROWS,
  QUERY_TIMEOUT_MS,
  SENSITIVE_IDENTIFIER,
  normalizeIdentifier,
  getDatabaseSchema,
  validateReadOnlySql,
  executeReadOnlySql,
  countTableFromQuestion,
};

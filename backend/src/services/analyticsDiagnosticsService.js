const mysql = require('mysql2/promise');
const analyticsDb = require('../config/analyticsDatabase');
const { verifyPrivileges } = require('./analyticsAuditService');
const { getSafeDatabaseErrorDetails } = require('../utils/safeDbError');

// Tabelas lidas pelo catálogo de indicadores do BI (ai.metrics.js).
const REQUIRED_TABLES = Object.freeze([
  'alunos', 'cursos', 'disciplinas', 'faltas', 'inscricoes',
  'matriculas', 'notas', 'turmas', 'usuarios',
]);
const CONNECT_TIMEOUT_MS = 10000;
const TLS_CERT_CODES = new Set([
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID',
  // O mysql2 agrupa as falhas de TLS neste código; a causa vem na mensagem.
  'HANDSHAKE_SSL_ERROR',
]);

function summarizeConfig(settings, configurationError) {
  const password = typeof settings.password === 'string' ? settings.password : '';
  const certificates = (settings.ca.match(/-----BEGIN CERTIFICATE-----/g) || []).length;
  return {
    host: settings.host || null,
    port: Number(settings.port) || null,
    user: settings.user || null,
    expectedUser: analyticsDb.REQUIRED_ANALYTICS_USER,
    userMatchesExpected: String(settings.user || '').toLocaleLowerCase('en-US') === analyticsDb.REQUIRED_ANALYTICS_USER,
    database: analyticsDb.ANALYTICS_DATABASE,
    // Nunca se devolve a palavra-passe; só propriedades que denunciam erros de cópia.
    passwordSet: password.length > 0,
    passwordLength: password.length,
    passwordHasEdgeWhitespace: password !== password.trim(),
    passwordWrappedInQuotes: /^(["']).*\1$/.test(password),
    sslCaPresent: certificates > 0 || settings.ca.length > 0,
    sslCaCertificates: certificates,
    production: settings.production,
    configurationError,
  };
}

// Traduz o erro observado numa orientação concreta (sem presumir uma causa única).
function hintsForError(details, config, trimmedPasswordConnects) {
  const hints = [];
  const code = details && details.code;
  const errno = details && details.errno;

  if (code === 'ER_ACCESS_DENIED_ERROR' || errno === 1045) {
    if (trimmedPasswordConnects) {
      hints.push('A ligação funciona com a palavra-passe sem espaços nas extremidades: remova espaços ou quebras de linha de DB_ANALYTICS_PASSWORD no Render.');
    }
    if (config.passwordHasEdgeWhitespace) hints.push('DB_ANALYTICS_PASSWORD tem espaços ou quebras de linha no início/fim.');
    if (config.passwordWrappedInQuotes) hints.push('DB_ANALYTICS_PASSWORD parece estar entre aspas; no Render o valor deve ser colado sem aspas.');
    hints.push('O servidor recebeu o pedido mas rejeitou a conta/palavra-passe. Confirme que DB_ANALYTICS_HOST e DB_ANALYTICS_PORT pertencem ao mesmo serviço Aiven onde a conta colegio_bi foi criada.');
    hints.push('Se redefiniu a palavra-passe no Aiven, actualize DB_ANALYTICS_PASSWORD no Render e volte a fazer deploy. Compare com uma ligação de teste feita fora do Render, com os mesmos valores.');
    hints.push('Confirme no Aiven que a conta não tem restrição de host que exclua o IP de saída do Render (o IP aparece em "message").');
  } else if (code === 'ER_DBACCESS_DENIED_ERROR' || errno === 1044) {
    hints.push('A conta autenticou, mas não tem acesso à base defaultdb.');
  } else if (code === 'ENOTFOUND') {
    hints.push('O nome em DB_ANALYTICS_HOST não existe (DNS). Copie o host do serviço MySQL no Aiven.');
  } else if (['ETIMEDOUT', 'ECONNREFUSED', 'EHOSTUNREACH', 'ECONNRESET'].includes(code)) {
    hints.push('Não foi possível alcançar o servidor: verifique DB_ANALYTICS_PORT e a lista de IPs permitidos do serviço Aiven (o IP de saída do Render tem de estar autorizado).');
  } else if (TLS_CERT_CODES.has(code)) {
    hints.push('O certificado do servidor não foi validado (TLS): DB_ANALYTICS_SSL_CA tem de ser o certificado CA do serviço Aiven (com as quebras de linha como \\n) e DB_ANALYTICS_HOST tem de ser o nome do certificado.');
  } else if (code === 'ER_NOT_SUPPORTED_AUTH_MODE' || errno === 1251) {
    hints.push('O método de autenticação da conta não é suportado pelo cliente mysql2.');
  }
  return hints;
}

function hintsForTable(entry) {
  if (entry.ok) return null;
  if (entry.errno === 1142 || entry.code === 'ER_TABLEACCESS_DENIED_ERROR' || entry.errno === 1143) {
    return `Conceda SELECT a colegio_bi em defaultdb.${entry.table}.`;
  }
  if (entry.errno === 1146 || entry.code === 'ER_NO_SUCH_TABLE') {
    return `A tabela ${entry.table} não existe em defaultdb (esquema diferente do esperado).`;
  }
  return `Falha ao ler ${entry.table}.`;
}

function splitAccount(account) {
  const text = String(account || '');
  const at = text.lastIndexOf('@');
  return at < 0 ? { user: text, host: null } : { user: text.slice(0, at), host: text.slice(at + 1) };
}

/**
 * Diagnóstico independente do Assistente BI: abre uma ligação nova (sem usar o pool),
 * executa as verificações por etapas e devolve um resultado estruturado e sem segredos.
 */
async function runDiagnostics({ env = process.env, createConnection = mysql.createConnection } = {}) {
  const settings = analyticsDb.readSettings(env);
  const configurationError = analyticsDb.validateSettings(settings);
  const config = summarizeConfig(settings, configurationError);
  // Todas as formas sob as quais a palavra-passe pode surgir numa mensagem de erro
  // (tal como configurada, sem espaços nas extremidades e sem aspas envolventes).
  const rawPassword = typeof settings.password === 'string' ? settings.password : '';
  const secrets = Array.from(new Set([
    rawPassword,
    rawPassword.trim(),
    rawPassword.trim().replace(/^(["'])([\s\S]*)\1$/, '$2'),
  ])).filter(Boolean);
  const result = {
    ok: false,
    checkedAt: new Date().toISOString(),
    config,
    stages: [],
    connection: null,
    privileges: null,
    tables: [],
    hints: [],
  };

  if (configurationError) {
    result.stages.push({ name: 'config', ok: false, error: { code: configurationError } });
    result.hints.push('Corrija a configuração DB_ANALYTICS_* antes de testar a ligação.');
    return result;
  }
  result.stages.push({ name: 'config', ok: true });

  const connectionOptions = (password) => ({
    host: settings.host,
    port: Number(settings.port),
    user: settings.user,
    password,
    database: analyticsDb.ANALYTICS_DATABASE,
    connectTimeout: CONNECT_TIMEOUT_MS,
    charset: 'utf8mb4',
    ssl: { rejectUnauthorized: true, ...(settings.ca ? { ca: settings.ca } : {}) },
  });

  let connection;
  const connectStarted = Date.now();
  try {
    connection = await createConnection(connectionOptions(settings.password));
    result.stages.push({ name: 'connect', ok: true, ms: Date.now() - connectStarted });
  } catch (error) {
    const details = getSafeDatabaseErrorDetails(error, secrets);
    result.stages.push({ name: 'connect', ok: false, ms: Date.now() - connectStarted, error: details });

    // Se a palavra-passe tem espaços nas extremidades, uma segunda tentativa prova se é essa a causa.
    let trimmedPasswordConnects = null;
    if (config.passwordHasEdgeWhitespace && (details.code === 'ER_ACCESS_DENIED_ERROR' || details.errno === 1045)) {
      try {
        const probe = await createConnection(connectionOptions(settings.password.trim()));
        trimmedPasswordConnects = true;
        await probe.end();
      } catch (_) {
        trimmedPasswordConnects = false;
      }
      config.trimmedPasswordConnects = trimmedPasswordConnects;
    }
    result.hints.push(...hintsForError(details, config, trimmedPasswordConnects));
    return result;
  }

  const step = async (name, fn) => {
    const started = Date.now();
    try {
      const data = await fn();
      result.stages.push({ name, ok: true, ms: Date.now() - started });
      return data;
    } catch (error) {
      result.stages.push({ name, ok: false, ms: Date.now() - started, error: getSafeDatabaseErrorDetails(error, secrets) });
      return undefined;
    }
  };

  try {
    await step('select_1', async () => {
      const [rows] = await connection.query('SELECT 1 AS ok');
      if (!rows[0] || Number(rows[0].ok) !== 1) throw new Error('SELECT 1 devolveu um resultado inesperado.');
    });

    const identity = await step('identity', async () => {
      const [rows] = await connection.query(
        'SELECT DATABASE() AS databaseName, USER() AS sessionUser, CURRENT_USER() AS matchedAccount, VERSION() AS mysqlVersion'
      );
      return rows[0] || {};
    });

    const ssl = await step('ssl', async () => {
      const [rows] = await connection.query("SHOW SESSION STATUS WHERE Variable_name IN ('Ssl_cipher', 'Ssl_version')");
      const byName = Object.fromEntries(rows.map((row) => [row.Variable_name, row.Value]));
      return { enabled: Boolean(byName.Ssl_cipher), protocol: byName.Ssl_version || null };
    });

    if (identity) {
      const matched = splitAccount(identity.matchedAccount);
      const session = splitAccount(identity.sessionUser);
      result.connection = {
        connected: true,
        database: identity.databaseName,
        mysqlVersion: identity.mysqlVersion,
        authenticatedUser: matched.user,
        matchedAccountHost: matched.host,
        clientHost: session.host,
        sslEnabled: ssl ? ssl.enabled : null,
        sslProtocol: ssl ? ssl.protocol : null,
      };
      if (identity.databaseName !== analyticsDb.ANALYTICS_DATABASE) {
        result.hints.push(`A sessão está na base "${identity.databaseName}" em vez de defaultdb.`);
      }
      if (matched.user !== analyticsDb.REQUIRED_ANALYTICS_USER) {
        result.hints.push(`A conta autenticada é "${matched.user}" e não colegio_bi.`);
      }
    }

    result.privileges = await step('privileges', async () => verifyPrivileges((sql) => connection.query(sql)));
    if (result.privileges === undefined) result.privileges = null;
    if (result.privileges && result.privileges.status !== 'verified') {
      result.hints.push(
        result.privileges.status === 'insecure'
          ? `A conta tem privilégios para além de SELECT em defaultdb: ${result.privileges.violations.join(', ')}.`
          : 'Não foi possível comprovar que a conta só tem SELECT em defaultdb.'
      );
    }

    for (const table of REQUIRED_TABLES) {
      const started = Date.now();
      try {
        // Os nomes vêm da lista fixa acima, nunca de input do utilizador.
        await connection.query(`SELECT 1 FROM \`${table}\` LIMIT 1`);
        result.tables.push({ table, ok: true, ms: Date.now() - started });
      } catch (error) {
        const entry = { table, ok: false, code: error.code, errno: error.errno };
        entry.hint = hintsForTable(entry);
        result.tables.push(entry);
        result.hints.push(entry.hint);
      }
    }
  } finally {
    try { await connection.end(); } catch (_) { /* ligação já terminada */ }
  }

  result.ok = result.stages.every((stage) => stage.ok) &&
    result.tables.every((entry) => entry.ok) &&
    Boolean(result.privileges) && result.privileges.status === 'verified';
  return result;
}

module.exports = { REQUIRED_TABLES, runDiagnostics, summarizeConfig, hintsForError };
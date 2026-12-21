const mysql = require('mysql2/promise');
require('dotenv').config();

// Conta dedicada de leitura. A ligação analítica nunca reutiliza a conta
// principal da aplicação nem contas administrativas.
const REQUIRED_ANALYTICS_USER = 'colegio_bi';
const ANALYTICS_DATABASE = 'defaultdb';

const CONFIG_MESSAGES = Object.freeze({
  ANALYTICS_DB_NOT_CONFIGURED:
    'Credenciais da ligação analítica incompletas. Defina DB_ANALYTICS_HOST, DB_ANALYTICS_PORT, DB_ANALYTICS_USER e DB_ANALYTICS_PASSWORD.',
  ANALYTICS_FORBIDDEN_USER:
    'A conta analítica configurada não é permitida. Utilize a conta de leitura colegio_bi.',
  ANALYTICS_INVALID_PORT: 'DB_ANALYTICS_PORT é inválida.',
  ANALYTICS_TLS_CA_REQUIRED:
    'Em produção, a ligação analítica exige DB_ANALYTICS_SSL_CA com o certificado CA do Aiven.',
  ANALYTICS_TLS_CA_INVALID: 'DB_ANALYTICS_SSL_CA não contém um certificado PEM válido.',
});

// O TiDB Cloud acrescenta um prefixo do cluster ao nome das contas
// ("4fKq2abc.colegio_bi"). O prefixo é aceite; o nome da conta continua fixo.
const CLUSTER_USER_PREFIX = /^[A-Za-z0-9]+\./;

function analyticsBaseUser(user) {
  return String(user || '').trim().replace(CLUSTER_USER_PREFIX, '').toLocaleLowerCase('en-US');
}

function isAllowedAnalyticsUser(user) {
  return analyticsBaseUser(user) === REQUIRED_ANALYTICS_USER;
}

let pool = null;
let poolKey = null;

function readSettings(env = process.env) {
  const ca = env.DB_ANALYTICS_SSL_CA
    ? String(env.DB_ANALYTICS_SSL_CA).replace(/\\n/g, '\n').trim()
    : '';
  return {
    host: env.DB_ANALYTICS_HOST,
    port: env.DB_ANALYTICS_PORT,
    user: env.DB_ANALYTICS_USER,
    password: env.DB_ANALYTICS_PASSWORD,
    ca,
    production: env.NODE_ENV === 'production',
  };
}

// Devolve um código de erro de configuração ou null. Nunca recorre a
// credenciais alternativas e nunca inclui segredos no resultado.
function validateSettings(settings) {
  if (!settings.host || !settings.port || !settings.user || !settings.password) {
    return 'ANALYTICS_DB_NOT_CONFIGURED';
  }
  const port = Number(settings.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return 'ANALYTICS_INVALID_PORT';
  if (!isAllowedAnalyticsUser(settings.user)) {
    return 'ANALYTICS_FORBIDDEN_USER';
  }
  if (settings.ca) {
    if (!/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(settings.ca)) {
      return 'ANALYTICS_TLS_CA_INVALID';
    }
  } else if (settings.production) {
    return 'ANALYTICS_TLS_CA_REQUIRED';
  }
  return null;
}

function configurationError() {
  return validateSettings(readSettings());
}

function isConfigured() {
  return configurationError() === null;
}

function buildError(code) {
  const error = new Error(CONFIG_MESSAGES[code] || CONFIG_MESSAGES.ANALYTICS_DB_NOT_CONFIGURED);
  error.code = code;
  return error;
}

function getPool() {
  const settings = readSettings();
  const code = validateSettings(settings);
  if (code) throw buildError(code);

  const key = [settings.host, settings.port, settings.user, settings.ca.length].join('|');
  if (pool && poolKey === key) return pool;

  pool = mysql.createPool({
    host: settings.host,
    port: Number(settings.port),
    user: settings.user,
    password: settings.password,
    database: ANALYTICS_DATABASE,
    waitForConnections: true,
    connectionLimit: 3,
    queueLimit: 20,
    connectTimeout: 10000,
    charset: 'utf8mb4',
    timezone: '+00:00',
    ssl: {
      rejectUnauthorized: true,
      ...(settings.ca ? { ca: settings.ca } : {}),
    },
  });
  poolKey = key;
  return pool;
}

async function query(sql, params = []) {
  return getPool().query(sql, params);
}

async function close() {
  if (pool) {
    const current = pool;
    pool = null;
    poolKey = null;
    await current.end();
  }
}

module.exports = {
  REQUIRED_ANALYTICS_USER,
  ANALYTICS_DATABASE,
  analyticsBaseUser,
  isAllowedAnalyticsUser,
  isConfigured,
  configurationError,
  validateSettings,
  readSettings,
  query,
  close,
};
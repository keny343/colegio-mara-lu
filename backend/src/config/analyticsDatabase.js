const mysql = require('mysql2/promise');
require('dotenv').config();

// Credenciais analíticas próprias; nunca reutiliza o utilizador normal da aplicação.
const analyticsHost = process.env.DB_ANALYTICS_HOST;
const analyticsPort = process.env.DB_ANALYTICS_PORT;
const analyticsUser = process.env.DB_ANALYTICS_USER;
const analyticsPassword = process.env.DB_ANALYTICS_PASSWORD;
const analyticsCa = process.env.DB_ANALYTICS_SSL_CA
  ? process.env.DB_ANALYTICS_SSL_CA.replace(/\\n/g, '\n')
  : undefined;

const FORBIDDEN_ANALYTICS_USERS = new Set(['avnadmin', 'root']);

function configurationError() {
  if (!analyticsHost || !analyticsPort || !analyticsUser || !analyticsPassword) {
    return 'ANALYTICS_DB_NOT_CONFIGURED';
  }
  if (FORBIDDEN_ANALYTICS_USERS.has(String(analyticsUser).toLocaleLowerCase('en-US'))) {
    return 'ANALYTICS_FORBIDDEN_USER';
  }
  return null;
}

const configError = configurationError();
const isConfigured = configError === null;

const pool = isConfigured
  ? mysql.createPool({
      host: analyticsHost,
      port: Number(analyticsPort),
      user: analyticsUser,
      password: analyticsPassword,
      database: 'defaultdb',
      waitForConnections: true,
      connectionLimit: 3,
      queueLimit: 20,
      connectTimeout: 10000,
      charset: 'utf8mb4',
      timezone: '+00:00',
      ssl: {
        rejectUnauthorized: true,
        ...(analyticsCa ? { ca: analyticsCa } : {}),
      },
    })
  : null;

async function query(sql, params = []) {
  if (!pool) {
    const error = new Error(
      configError === 'ANALYTICS_FORBIDDEN_USER'
        ? 'A conta analítica configurada não é permitida. Utilize a conta de leitura colegio_bi.'
        : 'Credenciais da ligação analítica incompletas. Defina DB_ANALYTICS_HOST, DB_ANALYTICS_PORT, DB_ANALYTICS_USER e DB_ANALYTICS_PASSWORD.'
    );
    error.code = configError || 'ANALYTICS_DB_NOT_CONFIGURED';
    throw error;
  }
  return pool.query(sql, params);
}

async function close() {
  if (pool) await pool.end();
}

module.exports = {
  isConfigured: () => isConfigured,
  configurationError: () => configError,
  query,
  close,
};

const mysql = require('mysql2/promise');
require('dotenv').config();

// Credenciais analíticas próprias; nunca reutiliza o utilizador normal da aplicação.
const analyticsUser = process.env.DB_ANALYTICS_USER;
const analyticsPassword = process.env.DB_ANALYTICS_PASSWORD;
const analyticsCa = process.env.DB_ANALYTICS_SSL_CA
  ? process.env.DB_ANALYTICS_SSL_CA.replace(/\\n/g, '\n')
  : undefined;

const isConfigured = Boolean(analyticsUser && analyticsPassword);

const pool = isConfigured
  ? mysql.createPool({
      host: process.env.DB_ANALYTICS_HOST || process.env.DB_HOST,
      port: Number(process.env.DB_ANALYTICS_PORT || process.env.DB_PORT || 3306),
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
    const error = new Error('Credenciais da ligação analítica não configuradas.');
    error.code = 'ANALYTICS_DB_NOT_CONFIGURED';
    throw error;
  }
  return pool.query(sql, params);
}

async function close() {
  if (pool) await pool.end();
}

module.exports = { isConfigured: () => isConfigured, query, close };

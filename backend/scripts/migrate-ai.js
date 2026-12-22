/**
 * Aplica as migrações dos assistentes de IA (migrations/ai/*.sql), por ordem.
 *
 * Seguro para correr várias vezes numa base com dados: as migrações usam
 * CREATE TABLE IF NOT EXISTS, e as que alteram tabelas trazem na 1.ª linha
 * "-- skip-if-column: tabela.coluna", sendo saltadas quando já foram aplicadas.
 *
 *   node scripts/migrate-ai.js     (ou npm run migrate:ai)
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const DIR = path.join(__dirname, '../migrations/ai');

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'colegio_mara_lu',
    multipleStatements: true,
    charset: 'utf8mb4',
    connectTimeout: 15000,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  try {
    for (const file of fs.readdirSync(DIR).filter((name) => name.endsWith('.sql')).sort()) {
      const sql = fs.readFileSync(path.join(DIR, file), 'utf8');
      const skip = sql.split('\n')[0].match(/^--\s*skip-if-column:\s*([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)/);
      if (skip) {
        const [[found]] = await conn.query(
          `SELECT COUNT(*) AS total FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
          [skip[1], skip[2]]
        );
        if (Number(found.total) > 0) {
          console.log(`  – ${file} (já aplicada: ${skip[1]}.${skip[2]} existe)`);
          continue;
        }
      }
      await conn.query(sql);
      console.log(`  ✓ ${file}`);
    }
    console.log('OK: migrações dos assistentes aplicadas.');
  } finally {
    await conn.end();
  }
}

main().catch((error) => {
  console.error('Erro:', error.message);
  process.exit(1);
});

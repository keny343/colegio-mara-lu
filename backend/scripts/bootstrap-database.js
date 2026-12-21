/**
 * Cria a base de dados completa do zero, num servidor MySQL/TiDB vazio.
 *
 * Usa as variáveis DB_* do .env (as mesmas do servidor). Pela ordem:
 *   1. setup_aiven.sql            — tabelas base
 *   2. migrate-academico.js       — tabelas académicas e cursos iniciais
 *   3. migrate-disciplina-classes — relação disciplina ↔ classe
 *   4. migrate-notas-angola.js    — períodos 1PP…3PT
 *   5. migrations/ai/*.sql        — assistentes, intervenções, sequência
 *   6. seed-demo.js (com --seed)  — contas e dados de demonstração
 *
 * Protecção: recusa-se a correr se a tabela `usuarios` já tiver registos,
 * porque setup_aiven.sql apaga e recria as tabelas. Nunca usar em produção
 * com dados reais.
 *
 *   node scripts/bootstrap-database.js          # só estrutura
 *   node scripts/bootstrap-database.js --seed   # estrutura + demonstração
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const mysql = require('mysql2/promise');

const ROOT = path.join(__dirname, '..');
const withSeed = process.argv.includes('--seed');

function connectionOptions(database) {
  return {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database,
    multipleStatements: true,
    charset: 'utf8mb4',
    connectTimeout: 15000,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  };
}

async function runSqlFile(conn, file) {
  const sql = fs.readFileSync(path.join(ROOT, file), 'utf8');
  await conn.query(sql);
  console.log(`  ✓ ${file}`);
}

function runScript(file) {
  const result = spawnSync(process.execPath, [path.join(ROOT, file)], {
    cwd: ROOT,
    env: process.env,
    encoding: 'utf8',
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
  if (result.status !== 0) {
    throw new Error(`${file} falhou:\n${output}`);
  }
  console.log(`  ✓ ${file}${output ? ` — ${output.split('\n').pop()}` : ''}`);
}

async function main() {
  const database = process.env.DB_NAME || 'colegio_mara_lu';
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME inválido.');

  console.log(`Base de dados: ${database} em ${process.env.DB_HOST || '127.0.0.1'}`);

  const admin = await mysql.createConnection(connectionOptions(undefined));
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();

  const conn = await mysql.createConnection(connectionOptions(database));
  try {
    const [tables] = await conn.query("SHOW TABLES LIKE 'usuarios'");
    if (tables.length) {
      const [[row]] = await conn.query('SELECT COUNT(*) AS total FROM usuarios');
      if (Number(row.total) > 0) {
        throw new Error(
          `A tabela usuarios já tem ${row.total} registo(s). Este script apaga e recria as tabelas; ` +
          'use-o só numa base de dados vazia.'
        );
      }
    }

    console.log('1. Estrutura base');
    await runSqlFile(conn, 'setup_aiven.sql');
  } finally {
    await conn.end();
  }

  console.log('2. Migrações académicas');
  runScript('scripts/migrate-academico.js');
  runScript('scripts/migrate-disciplina-classes.js');
  runScript('scripts/migrate-notas-angola.js');

  console.log('3. Migrações dos assistentes de IA');
  const aiConn = await mysql.createConnection(connectionOptions(database));
  try {
    const dir = path.join(ROOT, 'migrations/ai');
    for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
      await runSqlFile(aiConn, `migrations/ai/${file}`);
    }
  } finally {
    await aiConn.end();
  }

  if (withSeed) {
    console.log('4. Dados de demonstração');
    runScript('scripts/seed-demo.js');
  }

  console.log('\nConcluído.');
  if (!withSeed) console.log('Para criar as contas de demonstração: node scripts/seed-demo.js');
}

main().catch((error) => {
  console.error(`\nERRO: ${error.message}`);
  process.exit(1);
});

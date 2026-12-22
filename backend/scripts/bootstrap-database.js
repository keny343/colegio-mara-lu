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
 * com dados reais. Se a base tiver tabelas de uma tentativa anterior (sem
 * utilizadores), só as apaga com --reset.
 *
 * Collation: tudo em utf8mb4_general_ci, a mesma da ligação do mysql2.
 * No TiDB, misturar collations (unicode_ci, bin, general_ci) dá
 * "Illegal mix of collations" em comparações entre colunas e literais.
 *
 *   node scripts/bootstrap-database.js                  # só estrutura
 *   node scripts/bootstrap-database.js --seed           # estrutura + demonstração
 *   node scripts/bootstrap-database.js --reset --seed   # apaga tabelas vazias de tentativas anteriores
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const mysql = require('mysql2/promise');

const ROOT = path.join(__dirname, '..');
const withSeed = process.argv.includes('--seed');
const withReset = process.argv.includes('--reset');
const COLLATION = 'utf8mb4_general_ci';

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
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE ${COLLATION}`);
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

    const [existing] = await conn.query(
      'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()'
    );
    if (existing.length) {
      if (!withReset) {
        throw new Error(
          `A base já tem ${existing.length} tabela(s) (sem utilizadores), provavelmente de uma tentativa anterior. ` +
          'Para as apagar e começar do zero, corra outra vez com --reset.'
        );
      }
      console.log(`0. A apagar ${existing.length} tabela(s) de uma tentativa anterior`);
      await conn.query('SET FOREIGN_KEY_CHECKS=0');
      for (const { name } of existing) {
        await conn.query(`DROP TABLE IF EXISTS \`${String(name).replace(/`/g, '')}\``);
      }
      await conn.query('SET FOREIGN_KEY_CHECKS=1');
    }
    await conn.query(`ALTER DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE ${COLLATION}`);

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
      // "-- skip-if-column: tabela.coluna" na 1.ª linha: migração só para bases antigas.
      const firstLine = fs.readFileSync(path.join(dir, file), 'utf8').split('\n')[0];
      const skip = firstLine.match(/^--\s*skip-if-column:\s*([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)/);
      if (skip) {
        const [[found]] = await aiConn.query(
          `SELECT COUNT(*) AS total FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
          [skip[1], skip[2]]
        );
        if (Number(found.total) > 0) {
          console.log(`  – migrations/ai/${file} (desnecessária: ${skip[1]}.${skip[2]} já existe)`);
          continue;
        }
      }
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

/**
 * Prepara a base de dados para o uso real da escola.
 *
 * Por omissão só mostra um relatório (não altera nada):
 *   node scripts/preparar-uso-real.js
 *
 * Arquivar os dados de teste (reversível):
 *   node scripts/preparar-uso-real.js --arquivar [--so-demo | --so-teste] [--confirmar]
 *
 * Repor o que foi arquivado:
 *   node scripts/preparar-uso-real.js --repor backups/arquivo-AAAAMMDD-HHMMSS.json [--confirmar]
 *
 * «Arquivar» não apaga nada. Para as contas de demonstração (*.demo@colegio.ao)
 * e as de teste (@teste.colegio.ao):
 *   - a conta fica inactiva e recebe uma senha aleatória (as senhas publicadas
 *     deixam de funcionar);
 *   - as matrículas activas passam a «cancelada» (saem do BI e das pautas);
 *   - as inscrições pendentes ou em análise passam a «cancelada»;
 *   - as turmas da demo e do seed realista que ficam sem alunos activos são
 *     desactivadas.
 * O estado anterior de cada registo é guardado num ficheiro JSON em backups/,
 * que o --repor usa para voltar atrás. As senhas não são repostas: para voltar
 * a usar a demo, corra depois `npm run seed:demo` (repõe a senha publicada).
 *
 * Numa base remota (TiDB) as alterações exigem --confirmar.
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');

const ARGV = process.argv.slice(2);
const ARGS = new Set(ARGV);

const DEMO = { nome: 'demonstração', emailLike: '%.demo@colegio.ao', turmas: ['Demo 10A'] };
const TESTE = {
  nome: 'teste realista',
  emailLike: '%@teste.colegio.ao',
  turmas: ['5.ª A', '7.ª A', '9.ª A', '10.ª INF-A', '11.ª INF-A', '12.ª CEJ-A'],
};

function isLocal(host) {
  return !host || ['localhost', '127.0.0.1', '::1'].includes(host);
}

async function connect() {
  return mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: 'utf8mb4',
    multipleStatements: false,
    ssl: process.env.DB_SSL === 'true' ||
      (process.env.DB_HOST && process.env.DB_HOST.includes('aivencloud'))
      ? { rejectUnauthorized: false }
      : undefined,
  });
}

function grupos() {
  if (ARGS.has('--so-demo')) return [DEMO];
  if (ARGS.has('--so-teste')) return [TESTE];
  return [DEMO, TESTE];
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

async function lerGrupo(conn, g) {
  const [contas] = await conn.query(
    'SELECT id, email, role, ativo FROM usuarios WHERE email LIKE ? ORDER BY id',
    [g.emailLike]
  );
  const ids = contas.map((c) => c.id);
  let matriculas = [];
  let inscricoes = [];
  if (ids.length) {
    [matriculas] = await conn.query(
      `SELECT m.id, m.status, t.nome AS turma FROM matriculas m
       INNER JOIN alunos a ON a.id = m.aluno_id
       INNER JOIN turmas t ON t.id = m.turma_id
       WHERE a.usuario_id IN (?) AND m.status = 'ativa'`,
      [ids]
    );
    [inscricoes] = await conn.query(
      `SELECT i.id, i.status FROM inscricoes i
       WHERE i.usuario_id IN (?) AND i.status IN ('pendente', 'em_analise')`,
      [ids]
    );
  }
  const [turmas] = await conn.query(
    'SELECT id, nome, ano_letivo, ativo FROM turmas WHERE nome IN (?) AND ativo = 1',
    [g.turmas]
  );
  return { contas, matriculas, inscricoes, turmas };
}

/** Matrículas activas de pessoas reais (fora dos domínios de teste) numa turma. */
async function alunosReaisNaTurma(conn, turmaId) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS n FROM matriculas m
     INNER JOIN alunos a ON a.id = m.aluno_id
     INNER JOIN usuarios u ON u.id = a.usuario_id
     WHERE m.turma_id = ? AND m.status = 'ativa'
       AND u.email NOT LIKE ? AND u.email NOT LIKE ?`,
    [turmaId, DEMO.emailLike, TESTE.emailLike]
  );
  return Number(rows[0].n);
}

async function problemasDeDados(conn) {
  // Mesmas verificações que o BI mostra em «qualidade dos dados».
  const { QUALIDADE } = require('../src/modules/ai/ai.metrics.extra');
  const out = [];
  for (const c of QUALIDADE) {
    try {
      const [rows] = await conn.query(c.sql);
      if (rows.length) out.push({ titulo: c.titulo, gravidade: c.gravidade, n: rows.length, exemplos: rows.slice(0, 5).map((r) => r.exemplo) });
    } catch (err) {
      out.push({ titulo: c.titulo, gravidade: c.gravidade, n: null, erro: err.code || err.message });
    }
  }
  return out;
}

async function relatorio(conn) {
  console.log('\n== Dados de teste ainda activos ==');
  for (const g of [DEMO, TESTE]) {
    const r = await lerGrupo(conn, g);
    const activas = r.contas.filter((c) => c.ativo).length;
    console.log(`- ${g.nome}: ${activas} conta(s) activa(s) de ${r.contas.length}, ${r.matriculas.length} matrícula(s) activa(s), ` +
      `${r.inscricoes.length} inscrição(ões) por decidir, ${r.turmas.length} turma(s) activa(s) (${r.turmas.map((t) => t.nome).join(', ') || '—'})`);
  }

  console.log(`\nAdministradores reais activos (fora das contas de teste): ${await adminsReais(conn)}`);

  console.log('\n== Qualidade dos dados ==');
  const problemas = await problemasDeDados(conn);
  if (!problemas.length) console.log('Sem problemas encontrados.');
  for (const p of problemas) {
    if (p.erro) { console.log(`- [${p.gravidade}] ${p.titulo}: não foi possível verificar (${p.erro})`); continue; }
    console.log(`- [${p.gravidade}] ${p.titulo}: ${p.n} — ${p.exemplos.join('; ')}${p.n > 5 ? '; …' : ''}`);
  }

  console.log('\nNada foi alterado. Para arquivar os dados de teste: --arquivar (ver o topo do ficheiro).');
}

// ---------------------------------------------------------------------------
// Arquivar / repor
// ---------------------------------------------------------------------------

async function adminsReais(conn) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS n FROM usuarios
     WHERE role = 'admin' AND ativo = 1 AND email NOT LIKE ? AND email NOT LIKE ?`,
    [DEMO.emailLike, TESTE.emailLike]
  );
  return Number(rows[0].n);
}

async function arquivar(conn) {
  // Sem isto, arquivar a demo deixaria a escola sem ninguém para entrar como direcção.
  if (grupos().includes(DEMO) && (await adminsReais(conn)) === 0) {
    throw new Error('Não há nenhuma conta de administrador real activa. Crie-a primeiro (fora de *.demo@colegio.ao) e volte a correr.');
  }
  const backup = { criado_em: new Date().toISOString(), base: process.env.DB_HOST || 'localhost', usuarios: [], matriculas: [], inscricoes: [], turmas: [] };

  await conn.beginTransaction();
  try {
    for (const g of grupos()) {
      const r = await lerGrupo(conn, g);

      for (const c of r.contas) {
        const [[antes]] = await conn.query('SELECT id, ativo, senha FROM usuarios WHERE id = ?', [c.id]);
        backup.usuarios.push({ id: antes.id, email: c.email, ativo: antes.ativo, senha: antes.senha });
        const senha = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
        await conn.query('UPDATE usuarios SET ativo = 0, senha = ? WHERE id = ?', [senha, c.id]);
      }
      for (const m of r.matriculas) {
        backup.matriculas.push({ id: m.id, status: m.status });
        await conn.query("UPDATE matriculas SET status = 'cancelada' WHERE id = ?", [m.id]);
      }
      for (const i of r.inscricoes) {
        backup.inscricoes.push({ id: i.id, status: i.status });
        await conn.query("UPDATE inscricoes SET status = 'cancelada' WHERE id = ?", [i.id]);
      }
      for (const t of r.turmas) {
        const reais = await alunosReaisNaTurma(conn, t.id);
        if (reais > 0) {
          console.log(`  turma ${t.nome} (${t.ano_letivo}) mantém-se activa: tem ${reais} aluno(s) reais.`);
          continue;
        }
        backup.turmas.push({ id: t.id, nome: t.nome, ativo: t.ativo });
        await conn.query('UPDATE turmas SET ativo = 0 WHERE id = ?', [t.id]);
      }
      console.log(`- ${g.nome}: ${r.contas.length} conta(s), ${r.matriculas.length} matrícula(s), ${r.inscricoes.length} inscrição(ões) arquivadas.`);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }

  const dir = path.join(__dirname, '..', 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const carimbo = backup.criado_em.replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const ficheiro = path.join(dir, `arquivo-${carimbo}.json`);
  fs.writeFileSync(ficheiro, JSON.stringify(backup, null, 2));
  console.log(`\nTurmas desactivadas: ${backup.turmas.map((t) => t.nome).join(', ') || '—'}`);
  console.log(`Cópia do estado anterior: ${ficheiro}`);
  console.log('Guarde este ficheiro: contém os hashes das senhas antigas e não deve ir para o Git.');
}

async function repor(conn, ficheiro) {
  const backup = JSON.parse(fs.readFileSync(ficheiro, 'utf8'));
  await conn.beginTransaction();
  try {
    for (const u of backup.usuarios) await conn.query('UPDATE usuarios SET ativo = ?, senha = ? WHERE id = ?', [u.ativo, u.senha, u.id]);
    for (const m of backup.matriculas) await conn.query('UPDATE matriculas SET status = ? WHERE id = ?', [m.status, m.id]);
    for (const i of backup.inscricoes) await conn.query('UPDATE inscricoes SET status = ? WHERE id = ?', [i.status, i.id]);
    for (const t of backup.turmas) await conn.query('UPDATE turmas SET ativo = ? WHERE id = ?', [t.ativo, t.id]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
  console.log(`Reposto: ${backup.usuarios.length} conta(s), ${backup.matriculas.length} matrícula(s), ` +
    `${backup.inscricoes.length} inscrição(ões), ${backup.turmas.length} turma(s).`);
}

// ---------------------------------------------------------------------------

async function main() {
  const host = process.env.DB_HOST;
  const altera = ARGS.has('--arquivar') || ARGS.has('--repor');
  if (altera && !isLocal(host) && !ARGS.has('--confirmar')) {
    console.error(`A base de dados é remota (${host}). Acrescente --confirmar para alterar.`);
    process.exit(1);
  }

  const conn = await connect();
  console.log(`Base: ${host || 'localhost'}`);
  try {
    if (ARGS.has('--repor')) {
      const ficheiro = ARGV[ARGV.indexOf('--repor') + 1];
      if (!ficheiro || ficheiro.startsWith('--')) throw new Error('Indique o ficheiro: --repor backups/arquivo-….json');
      await repor(conn, ficheiro);
    } else if (ARGS.has('--arquivar')) {
      await arquivar(conn);
      await relatorio(conn);
    } else {
      await relatorio(conn);
    }
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Erro:', err.message);
    process.exit(1);
  });
}

module.exports = { lerGrupo, DEMO, TESTE };

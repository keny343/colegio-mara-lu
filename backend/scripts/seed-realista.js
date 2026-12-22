/**
 * Dados de teste realistas para os assistentes e o BI.
 *
 * Cria 6 turmas (do primário ao II ciclo), cerca de 60 alunos, 8 professores,
 * horários, notas dos 3 trimestres (o 3.º ainda a decorrer em algumas turmas),
 * faltas e inscrições em vários estados. Os valores são gerados com uma
 * semente fixa: correr outra vez não duplica nada nem muda as notas.
 *
 * Só toca nos seus próprios registos: pessoas com e-mail @teste.colegio.ao e
 * as turmas da lista abaixo. Disciplinas e cursos são reutilizados quando já
 * existem (procurados pelo nome e curso).
 *
 *   node scripts/seed-realista.js              (base local)
 *   node scripts/seed-realista.js --confirmar  (base remota, ex.: TiDB)
 *   node scripts/seed-realista.js --limpar --confirmar   (remove os dados de teste)
 */

require('dotenv').config();
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');

const DOMINIO = '@teste.colegio.ao';
const SENHA = process.env.DEMO_SENHA || 'demo1234';
const SEMENTE = 20261222;

const ARGS = new Set(process.argv.slice(2));

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

const TURMAS = [
  { nome: '5.ª A', classe: 5, curso: null, turno: 'manha', alunos: 10, terceiroCompleto: true },
  { nome: '7.ª A', classe: 7, curso: null, turno: 'manha', alunos: 10, terceiroCompleto: true },
  { nome: '9.ª A', classe: 9, curso: null, turno: 'tarde', alunos: 10, terceiroCompleto: false },
  { nome: '10.ª INF-A', classe: 10, curso: 'Informática', turno: 'manha', alunos: 11, terceiroCompleto: false },
  { nome: '11.ª INF-A', classe: 11, curso: 'Informática', turno: 'tarde', alunos: 10, terceiroCompleto: true },
  { nome: '12.ª CEJ-A', classe: 12, curso: 'Ciências Económicas e Jurídicas', turno: 'tarde', alunos: 10, terceiroCompleto: false },
];

// [nome, curso (null = geral), classes, disciplina-chave, dificuldade (-) / facilidade (+)]
const DISCIPLINAS = [
  ['Língua Portuguesa', null, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], false, 0],
  ['Matemática', null, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], false, -0.08],
  ['Estudo do Meio', null, [1, 2, 3, 4, 5, 6], false, 0.05],
  ['Educação Moral e Cívica', null, [1, 2, 3, 4, 5, 6], false, 0.08],
  ['Física', null, [7, 8, 9, 10, 11, 12], false, -0.1],
  ['Química', null, [7, 8, 9], false, -0.06],
  ['Biologia', null, [7, 8, 9], false, 0.02],
  ['História', null, [7, 8, 9], false, 0.04],
  ['Geografia', null, [7, 8, 9], false, 0.03],
  ['Inglês', null, [7, 8, 9, 10, 11, 12], false, 0.02],
  ['Técnicas de Programação', 'Informática', [10, 11, 12, 13], true, -0.04],
  ['Redes de Computadores', 'Informática', [10, 11, 12, 13], true, -0.02],
  ['Economia', 'Ciências Económicas e Jurídicas', [10, 11, 12], true, -0.03],
  ['Introdução ao Direito', 'Ciências Económicas e Jurídicas', [10, 11, 12], true, 0],
  ['Contabilidade', 'Ciências Económicas e Jurídicas', [10, 11, 12], true, -0.07],
];

function disciplinasDaTurma(turma) {
  return DISCIPLINAS.filter(([, curso, classes]) =>
    classes.includes(turma.classe) && (curso === null || curso === turma.curso)
  ).filter(([nome]) => !(turma.classe >= 10 && ['Química', 'Biologia', 'História', 'Geografia'].includes(nome)))
    .map(([nome, curso]) => `${nome}|${curso || ''}`);
}

const PROFESSORES = [
  { nome: 'Domingos Teixeira', disciplinas: ['Língua Portuguesa'] },
  { nome: 'Esperança Mateus', disciplinas: ['Matemática'] },
  { nome: 'Adelino Cassoma', disciplinas: ['Física', 'Química'] },
  { nome: 'Teresa Lukombo', disciplinas: ['Biologia', 'Estudo do Meio', 'Educação Moral e Cívica'] },
  { nome: 'Manuel Ngola', disciplinas: ['História', 'Geografia', 'Introdução ao Direito'] },
  { nome: 'Rosa Kiala', disciplinas: ['Inglês'] },
  { nome: 'Nelson Cambuta', disciplinas: ['Técnicas de Programação', 'Redes de Computadores'] },
  { nome: 'Celeste Fernandes', disciplinas: ['Economia', 'Contabilidade'] },
];

const NOMES_M = ['António', 'João', 'Manuel', 'Pedro', 'Francisco', 'Paulo', 'Mateus', 'Domingos', 'Afonso', 'Kiluanji', 'Ndala', 'Edson', 'Délcio', 'Helder', 'Mauro', 'Valdemar', 'Yuri', 'Lukeny', 'Osvaldo', 'Bráulio'];
const NOMES_F = ['Maria', 'Ana', 'Joana', 'Teresa', 'Esperança', 'Luzia', 'Isabel', 'Rosa', 'Celeste', 'Nzinga', 'Ngueve', 'Wany', 'Yolanda', 'Djamila', 'Elsa', 'Graça', 'Madalena', 'Feliciana', 'Neusa', 'Cátia', 'Edna'];
const APELIDOS = ['Silva', 'dos Santos', 'Fernandes', 'Mateus', 'Domingos', 'Kiala', 'Lukombo', 'Ngola', 'Cassoma', 'Cambuta', 'Bento', 'Neto', 'Tchissola', 'Kangamba', 'Muhongo', 'Sebastião', 'Afonso', 'Lopes', 'Paulo', 'Quintas'];

const PERIODOS = ['1PP', '1PT', '2PP', '2PT', '3PP', '3PT'];

// ---------------------------------------------------------------------------
// Aleatoriedade determinística
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Cada entidade tem a sua própria sequência (semente + chave), para que voltar
// a correr o script gere exactamente os mesmos valores, mesmo que alguns
// registos já existam.
let rand = mulberry32(SEMENTE);
function seed(key) {
  let h = SEMENTE;
  for (const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0;
  rand = mulberry32(h);
}
const pick = (list) => list[Math.floor(rand() * list.length)];
function normal(mean, sd) {
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function slug(text) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '');
}

// ---------------------------------------------------------------------------
// Ligação
// ---------------------------------------------------------------------------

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
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
}

async function bulkInsert(conn, table, columns, rows, chunk = 400) {
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const placeholders = part.map(() => `(${columns.map(() => '?').join(',')})`).join(',');
    await conn.query(`INSERT INTO ${table} (${columns.join(',')}) VALUES ${placeholders}`, part.flat());
  }
}

// ---------------------------------------------------------------------------
// Limpeza (só os registos de teste)
// ---------------------------------------------------------------------------

async function limpar(conn, ano) {
  const [users] = await conn.query('SELECT id FROM usuarios WHERE email LIKE ?', [`%${DOMINIO}`]);
  const ids = users.map((u) => u.id);
  if (ids.length) {
    const [alunos] = await conn.query('SELECT id FROM alunos WHERE usuario_id IN (?)', [ids]);
    const alunoIds = alunos.map((a) => a.id);
    if (alunoIds.length) {
      await conn.query('DELETE FROM inscricoes WHERE aluno_id IN (?)', [alunoIds]);
    }
    // notas/faltas/matrículas/alunos saem em cascata; turma_professores também.
    await conn.query('DELETE FROM usuarios WHERE id IN (?)', [ids]);
  }
  // Turmas da lista que ficaram sem alunos.
  const nomes = TURMAS.map((t) => t.nome);
  const [turmas] = await conn.query(
    `SELECT t.id FROM turmas t
     LEFT JOIN matriculas m ON m.turma_id = t.id
     WHERE t.nome IN (?) AND t.ano_letivo = ?
     GROUP BY t.id HAVING COUNT(m.id) = 0`,
    [nomes, ano]
  );
  if (turmas.length) await conn.query('DELETE FROM turmas WHERE id IN (?)', [turmas.map((t) => t.id)]);
  console.log(`Removidos: ${ids.length} contas de teste e ${turmas.length} turmas vazias.`);
}

// ---------------------------------------------------------------------------
// Principal
// ---------------------------------------------------------------------------

async function anoLetivo(conn) {
  if (process.env.DEMO_ANO_LETIVO) return Number(process.env.DEMO_ANO_LETIVO);
  const [rows] = await conn.query("SELECT ano_letivo FROM turmas WHERE nome = 'Demo 10A' ORDER BY ano_letivo DESC LIMIT 1");
  return rows.length ? Number(rows[0].ano_letivo) : new Date().getFullYear();
}

async function obterOuCriarUsuario(conn, { nome, email, role, ativo, senhaHash }) {
  const [rows] = await conn.query('SELECT id FROM usuarios WHERE email = ? LIMIT 1', [email]);
  if (rows.length) return rows[0].id;
  const [r] = await conn.query(
    'INSERT INTO usuarios (nome, email, senha, role, ativo) VALUES (?, ?, ?, ?, ?)',
    [nome, email, senhaHash, role, ativo ? 1 : 0]
  );
  return r.insertId;
}

async function main() {
  const host = process.env.DB_HOST;
  if (!isLocal(host) && !ARGS.has('--confirmar')) {
    console.error(`A base de dados é remota (${host}). Acrescente --confirmar para continuar.`);
    process.exit(1);
  }

  const conn = await connect();
  const ANO = await anoLetivo(conn);
  console.log(`Base: ${host || 'localhost'} · ano lectivo ${ANO}`);

  if (ARGS.has('--limpar')) {
    await limpar(conn, ANO);
    await conn.end();
    return;
  }

  const senhaHash = await bcrypt.hash(SENHA, 10);
  const [colunaChave] = await conn.query("SHOW COLUMNS FROM disciplinas LIKE 'disciplina_chave'");
  const temChave = colunaChave.length > 0;

  // ---- Cursos -----------------------------------------------------------
  const cursoIds = {};
  for (const nome of [...new Set(TURMAS.map((t) => t.curso).concat(DISCIPLINAS.map((d) => d[1])).filter(Boolean))]) {
    const [rows] = await conn.query('SELECT id FROM cursos WHERE nome = ? LIMIT 1', [nome]);
    if (rows.length) cursoIds[nome] = rows[0].id;
    else {
      const [r] = await conn.query('INSERT INTO cursos (nome, ativo) VALUES (?, 1)', [nome]);
      cursoIds[nome] = r.insertId;
    }
  }

  // ---- Disciplinas -------------------------------------------------------
  const disciplinaIds = {};
  const facilidade = {};
  for (const [nome, curso, classes, chave, fac] of DISCIPLINAS) {
    const key = `${nome}|${curso || ''}`;
    const cursoId = curso ? cursoIds[curso] : null;
    const [rows] = await conn.query(
      `SELECT id FROM disciplinas WHERE nome = ? AND ${cursoId ? 'curso_id = ?' : 'curso_id IS NULL'} LIMIT 1`,
      cursoId ? [nome, cursoId] : [nome]
    );
    let id = rows[0]?.id;
    if (!id) {
      const cols = ['nome', 'curso_id', 'serie_min', 'serie_max', 'ativo'].concat(temChave ? ['disciplina_chave'] : []);
      const vals = [nome, cursoId, Math.min(...classes), Math.max(...classes), 1].concat(temChave ? [chave ? 1 : 0] : []);
      const [r] = await conn.query(`INSERT INTO disciplinas (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, vals);
      id = r.insertId;
    }
    await conn.query(
      `INSERT IGNORE INTO disciplina_classes (disciplina_id, serie_classe) VALUES ${classes.map(() => '(?, ?)').join(',')}`,
      classes.flatMap((c) => [id, c])
    );
    disciplinaIds[key] = id;
    facilidade[key] = fac;
  }

  // ---- Professores -------------------------------------------------------
  const professorPorDisciplina = {};
  for (const prof of PROFESSORES) {
    const id = await obterOuCriarUsuario(conn, {
      nome: prof.nome,
      email: `prof.${slug(prof.nome)}${DOMINIO}`,
      role: 'professor',
      ativo: true,
      senhaHash,
    });
    prof.disciplinas.forEach((d) => { professorPorDisciplina[d] = id; });
  }

  // ---- Turmas, horários, professores por turma ---------------------------
  const DIAS = ['segunda', 'terca', 'quarta', 'quinta', 'sexta'];
  const BLOCOS = { manha: [['07:30:00', '09:00:00'], ['09:15:00', '10:45:00'], ['11:00:00', '12:30:00']], tarde: [['13:00:00', '14:30:00'], ['14:45:00', '16:15:00'], ['16:30:00', '18:00:00']] };
  const resumo = { turmas: 0, alunos: 0, notas: 0, faltas: 0, horarios: 0, inscricoes: 0 };
  const turmaInfo = [];

  for (const [ti, turma] of TURMAS.entries()) {
    const cursoId = turma.curso ? cursoIds[turma.curso] : null;
    const [rows] = await conn.query('SELECT id FROM turmas WHERE nome = ? AND ano_letivo = ? LIMIT 1', [turma.nome, ANO]);
    let turmaId = rows[0]?.id;
    if (!turmaId) {
      const [r] = await conn.query(
        'INSERT INTO turmas (nome, ano_letivo, serie_classe, curso_id, turno, ativo) VALUES (?, ?, ?, ?, ?, 1)',
        [turma.nome, ANO, turma.classe, cursoId, turma.turno]
      );
      turmaId = r.insertId;
      resumo.turmas += 1;
    }
    const discKeys = disciplinasDaTurma(turma);
    for (const key of discKeys) {
      const nome = key.split('|')[0];
      await conn.query(
        'INSERT IGNORE INTO turma_professores (turma_id, disciplina_id, professor_id) VALUES (?, ?, ?)',
        [turmaId, disciplinaIds[key], professorPorDisciplina[nome]]
      );
    }

    // Horário: cada disciplina 2 vezes por semana, sem sobreposições.
    const [hExist] = await conn.query('SELECT COUNT(*) AS n FROM horarios WHERE turma_id = ?', [turmaId]);
    if (!Number(hExist[0].n)) {
      const slots = [];
      DIAS.forEach((dia) => BLOCOS[turma.turno].forEach(([ini, fim]) => slots.push([dia, ini, fim])));
      const linhas = [];
      discKeys.forEach((key, i) => {
        [i, i + discKeys.length].forEach((s) => {
          const slot = slots[(s * 7 + ti) % slots.length];
          if (!linhas.some((l) => l[2] === slot[0] && l[3] === slot[1])) {
            linhas.push([turmaId, disciplinaIds[key], slot[0], slot[1], slot[2], `Sala ${10 + ti}`]);
          }
        });
      });
      await bulkInsert(conn, 'horarios', ['turma_id', 'disciplina_id', 'dia_semana', 'hora_inicio', 'hora_fim', 'sala'], linhas);
      resumo.horarios += linhas.length;
    }
    turmaInfo.push({ ...turma, id: turmaId, discKeys });
  }

  // ---- Alunos e matrículas -----------------------------------------------
  const matriculas = []; // { id, turma, capacidade }
  let contador = 0;
  for (const turma of turmaInfo) {
    for (let i = 0; i < turma.alunos; i += 1) {
      contador += 1;
      seed(`aluno-${contador}`);
      const feminino = rand() < 0.52;
      const nome = `${pick(feminino ? NOMES_F : NOMES_M)} ${pick(APELIDOS)} ${pick(APELIDOS)}`;
      const email = `aluno${String(contador).padStart(3, '0')}${DOMINIO}`;
      // Capacidade do aluno (0–1): a maioria entre 0,5 e 0,8; alguns em risco.
      const capacidade = clamp(rand() < 0.15 ? normal(0.4, 0.06) : normal(0.66, 0.11), 0.2, 0.97);
      const ativo = rand() > 0.08;
      const usuarioId = await obterOuCriarUsuario(conn, { nome, email, role: 'aluno', ativo, senhaHash });

      const [aRows] = await conn.query('SELECT id FROM alunos WHERE usuario_id = ? LIMIT 1', [usuarioId]);
      let alunoId = aRows[0]?.id;
      if (!alunoId) {
        const idade = turma.classe + 6;
        const nascimento = `${ANO - idade}-${String(1 + Math.floor(rand() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`;
        const [r] = await conn.query(
          `INSERT INTO alunos (usuario_id, nome, data_nascimento, sexo, nacionalidade, responsavel)
           VALUES (?, ?, ?, ?, 'Angolana', ?)`,
          [usuarioId, nome, nascimento, feminino ? 'F' : 'M', `${pick(NOMES_F)} ${nome.split(' ').slice(-1)[0]}`]
        );
        alunoId = r.insertId;
        resumo.alunos += 1;
      }
      const [mRows] = await conn.query(
        'SELECT id FROM matriculas WHERE aluno_id = ? AND turma_id = ? AND ano_letivo = ? LIMIT 1',
        [alunoId, turma.id, ANO]
      );
      let matriculaId = mRows[0]?.id;
      if (!matriculaId) {
        const [r] = await conn.query(
          "INSERT INTO matriculas (aluno_id, turma_id, ano_letivo, status) VALUES (?, ?, ?, 'ativa')",
          [alunoId, turma.id, ANO]
        );
        matriculaId = r.insertId;
      }
      matriculas.push({ id: matriculaId, turma, capacidade, alunoId, usuarioId, n: contador });
    }
  }

  // ---- Notas ---------------------------------------------------------------
  const ids = matriculas.map((m) => m.id);
  const [existentes] = await conn.query('SELECT matricula_id, disciplina_id, periodo FROM notas WHERE matricula_id IN (?)', [ids]);
  const jaTem = new Set(existentes.map((n) => `${n.matricula_id}|${n.disciplina_id}|${n.periodo}`));
  const novasNotas = [];
  for (const m of matriculas) {
    seed(`notas-${m.n}`);
    const max = m.turma.classe <= 6 ? 10 : 20;
    // Alguns alunos ficam com uma prova por lançar no 2.º trimestre (incompletos).
    const faltaProva = rand() < 0.06;
    for (const key of m.turma.discKeys) {
      const nomeDisc = key.split('|')[0];
      const profId = professorPorDisciplina[nomeDisc];
      const base = m.capacidade + facilidade[key] + normal(0, 0.05);
      PERIODOS.forEach((periodo, pi) => {
        if (periodo === '3PT' && !m.turma.terceiroCompleto) return;
        if (faltaProva && periodo === '2PT' && nomeDisc === m.turma.discKeys[0].split('|')[0]) return;
        const progresso = (pi >> 1) * 0.015; // ligeira melhoria ao longo do ano
        const nota = Math.round(clamp(normal(base + progresso, 0.07), 0.05, 1) * max);
        const k = `${m.id}|${disciplinaIds[key]}|${periodo}`;
        if (!jaTem.has(k)) novasNotas.push([m.id, disciplinaIds[key], periodo, nota, profId]);
      });
    }
  }
  await bulkInsert(conn, 'notas', ['matricula_id', 'disciplina_id', 'periodo', 'nota', 'professor_id'], novasNotas);
  resumo.notas = novasNotas.length;

  // ---- Faltas --------------------------------------------------------------
  const [fExist] = await conn.query("SELECT matricula_id, disciplina_id, DATE_FORMAT(data_falta, '%Y-%m-%d') AS dia FROM faltas WHERE matricula_id IN (?)", [ids]);
  const temFalta = new Set(fExist.map((f) => `${f.matricula_id}|${f.disciplina_id}|${f.dia}`));
  const novasFaltas = [];
  const inicio = new Date(`${ANO}-02-02T00:00:00Z`).getTime();
  for (const m of matriculas) {
    seed(`faltas-${m.n}`);
    const quantas = Math.max(0, Math.round(normal(m.capacidade < 0.5 ? 7 : 2.5, 2)));
    for (let i = 0; i < quantas; i += 1) {
      const key = pick(m.turma.discKeys);
      let data = new Date(inicio + Math.floor(rand() * 280) * 86400000);
      while ([0, 6].includes(data.getUTCDay())) data = new Date(data.getTime() + 86400000);
      const dia = data.toISOString().slice(0, 10);
      // Os números aleatórios são tirados antes de saber se a falta já existe,
      // para a sequência ser igual em todas as execuções.
      const justificada = rand() < 0.3 ? pick(['Doença, com atestado entregue', 'Assunto familiar justificado pelo encarregado', 'Consulta médica']) : null;
      const k = `${m.id}|${disciplinaIds[key]}|${dia}`;
      if (temFalta.has(k)) continue;
      temFalta.add(k);
      novasFaltas.push([m.id, disciplinaIds[key], dia, justificada, professorPorDisciplina[key.split('|')[0]]]);
    }
  }
  await bulkInsert(conn, 'faltas', ['matricula_id', 'disciplina_id', 'data_falta', 'justificativa', 'professor_id'], novasFaltas);
  resumo.faltas = novasFaltas.length;

  // ---- Inscrições (candidatos) ---------------------------------------------
  const ESTADOS = ['pendente', 'pendente', 'pendente', 'em_analise', 'em_analise', 'aprovada', 'aprovada', 'rejeitada'];
  const [series] = await conn.query('SELECT id, ordem FROM series WHERE ativo = 1 ORDER BY ordem');
  if (series.length) {
    for (const [i, estado] of ESTADOS.entries()) {
      seed(`candidato-${i}`);
      const feminino = i % 2 === 0;
      const nome = `${pick(feminino ? NOMES_F : NOMES_M)} ${pick(APELIDOS)}`;
      const usuarioId = await obterOuCriarUsuario(conn, {
        nome, email: `candidato${i + 1}${DOMINIO}`, role: 'aluno', ativo: false, senhaHash,
      });
      const [aRows] = await conn.query('SELECT id FROM alunos WHERE usuario_id = ? LIMIT 1', [usuarioId]);
      let alunoId = aRows[0]?.id;
      if (!alunoId) {
        const [r] = await conn.query(
          "INSERT INTO alunos (usuario_id, nome, data_nascimento, sexo, nacionalidade) VALUES (?, ?, ?, ?, 'Angolana')",
          [usuarioId, nome, `${ANO - 12 - (i % 6)}-03-15`, feminino ? 'F' : 'M']
        );
        alunoId = r.insertId;
      }
      const [insc] = await conn.query('SELECT id FROM inscricoes WHERE aluno_id = ? LIMIT 1', [alunoId]);
      if (!insc.length) {
        const serie = series[(i * 3) % series.length];
        await conn.query(
          'INSERT INTO inscricoes (usuario_id, aluno_id, serie_id, ano_letivo, status, motivo_rejeicao) VALUES (?, ?, ?, ?, ?, ?)',
          [usuarioId, alunoId, serie.id, ANO + 1, estado, estado === 'rejeitada' ? 'Documentação incompleta' : null]
        );
        resumo.inscricoes += 1;
      }
    }
  }

  await conn.end();

  const emRisco = matriculas.filter((m) => m.capacidade < 0.5).length;
  console.log('\nDados de teste prontos:');
  console.log(`  - turmas novas: ${resumo.turmas} (de ${TURMAS.length}): ${TURMAS.map((t) => t.nome).join(', ')}`);
  console.log(`  - alunos novos: ${resumo.alunos} (total na lista: ${matriculas.length}; cerca de ${emRisco} com dificuldades)`);
  console.log(`  - professores: ${PROFESSORES.length}`);
  console.log(`  - notas novas: ${resumo.notas} · faltas novas: ${resumo.faltas} · aulas no horário: ${resumo.horarios} · inscrições novas: ${resumo.inscricoes}`);
  console.log(`  - 3.º trimestre ainda a decorrer em: ${TURMAS.filter((t) => !t.terceiroCompleto).map((t) => t.nome).join(', ')}`);
  console.log(`\nContas de teste: e-mails ${DOMINIO} (ex.: aluno001${DOMINIO}), senha "${SENHA}".`);
  console.log('Para remover: node scripts/seed-realista.js --limpar [--confirmar]');
}

main().catch((err) => {
  console.error('Falhou:', err.message);
  process.exit(1);
});

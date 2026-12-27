/**
 * Apoio à decisão: evolução no tempo, metas com semáforos, índice de risco do
 * aluno e seguimento das decisões (alertas enviados → resultado medido).
 *
 * Os cálculos são determinísticos e feitos aqui no backend, a partir da mesma
 * matriz académica usada pelo resto do BI. A IA nunca calcula estes valores.
 */
const db = require('../../config/database');

const minimoDaClasse = (classe) => (Number(classe) <= 6 ? 5 : 10);
const maximoDaClasse = (classe) => (Number(classe) <= 6 ? 10 : 20);
const round1 = (v) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10) / 10);
const pct = (parte, total) => (total > 0 ? round1((parte / total) * 100) : null);
const media = (valores) => (valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : null);

// ---------------------------------------------------------------------------
// Médias por trimestre
// ---------------------------------------------------------------------------

/** Média de uma disciplina num trimestre: média das provas já lançadas. */
function mediaDoTrimestre(disciplina, trimestre) {
  const n = disciplina.notas && disciplina.notas[trimestre];
  if (!n) return null;
  return media([n.parcial, n.trimestral].filter((v) => v !== null && v !== undefined));
}

/** Média actual de uma disciplina: média dos trimestres com notas. */
function mediaActual(disciplina) {
  return media([1, 2, 3].map((t) => mediaDoTrimestre(disciplina, t)).filter((v) => v !== null));
}

/** Média trimestral completa: só com a parcial e a trimestral lançadas. */
function mediaTrimestralCompleta(disciplina, trimestre) {
  const n = disciplina.notas && disciplina.notas[trimestre];
  if (!n || n.parcial == null || n.trimestral == null) return null;
  return (Number(n.parcial) + Number(n.trimestral)) / 2;
}

/**
 * Situação de um aluno num trimestre (ou null se ainda não há notas).
 * Para comparar trimestres usam-se só disciplinas com as duas provas
 * lançadas: um trimestre a meio não parece "melhor" só por ter menos provas.
 */
function alunoNoTrimestre(student, trimestre) {
  const minimo = minimoDaClasse(student.classe);
  const maximo = maximoDaClasse(student.classe);
  const medias = (student.disciplinas || []).map((d) => mediaTrimestralCompleta(d, trimestre)).filter((v) => v !== null);
  if (!medias.length) return null;
  return {
    negativas: medias.filter((v) => v < minimo).length,
    mediaPct: (media(medias) / maximo) * 100,
  };
}

// ---------------------------------------------------------------------------
// 1. Evolução por trimestre (comparação no tempo)
// ---------------------------------------------------------------------------

function resumoTrimestres(students) {
  return [1, 2, 3].map((t) => {
    const sit = students.map((s) => alunoNoTrimestre(s, t)).filter(Boolean);
    return {
      trimestre: t,
      alunos: sit.length,
      com_negativas_pct: sit.length ? pct(sit.filter((x) => x.negativas > 0).length, sit.length) : null,
      media_pct: sit.length ? round1(media(sit.map((x) => x.mediaPct))) : null,
    };
  });
}

/**
 * Variação da % de alunos com negativas entre os dois últimos trimestres com
 * notas completas, só com os alunos que têm notas nos dois (população igual,
 * para a comparação ser justa quando uma turma ainda não fechou o trimestre).
 */
function variacaoComparavel(students) {
  const sit = students.map((s) => [1, 2, 3].map((t) => alunoNoTrimestre(s, t)));
  const comDados = [1, 2, 3].filter((t) => sit.some((x) => x[t - 1]));
  if (comDados.length < 2) return null;
  const [de, para] = comDados.slice(-2);
  const pares = sit.filter((x) => x[de - 1] && x[para - 1]);
  if (!pares.length) return null;
  const antes = pct(pares.filter((x) => x[de - 1].negativas > 0).length, pares.length);
  const depois = pct(pares.filter((x) => x[para - 1].negativas > 0).length, pares.length);
  return { de, para, valor: round1(depois - antes), alunos: pares.length };
}

function calcularEvolucao(students) {
  const porTurma = new Map();
  for (const s of students) {
    if (!porTurma.has(s.turma)) porTurma.set(s.turma, { turma: s.turma, turma_id: s.turma_id, classe: s.classe, alunos: [] });
    porTurma.get(s.turma).alunos.push(s);
  }
  const global = resumoTrimestres(students);
  const linhas = [...porTurma.values()].map((t) => {
    const tri = resumoTrimestres(t.alunos);
    const v = variacaoComparavel(t.alunos);
    return {
      turma: t.turma,
      turma_id: t.turma_id,
      classe: t.classe,
      t1: tri[0].com_negativas_pct,
      t2: tri[1].com_negativas_pct,
      t3: tri[2].com_negativas_pct,
      variacao: v ? v.valor : null,
      tendencia: !v ? 'sem comparação' : v.valor <= -5 ? 'a melhorar' : v.valor >= 5 ? 'a piorar' : 'estável',
    };
  }).sort((a, b) => (b.variacao ?? -999) - (a.variacao ?? -999));
  return { global, linhas, variacaoGlobal: variacaoComparavel(students) };
}

// ---------------------------------------------------------------------------
// 2. Metas e semáforos
// ---------------------------------------------------------------------------

/**
 * Metas por omissão (a direcção pode mudá-las). "max": o valor deve ficar
 * abaixo; "min": deve ficar acima. A zona amarela é a margem de tolerância.
 */
const METAS_PADRAO = Object.freeze({
  negativas_pct: { label: 'Alunos com negativas na média actual (%)', tipo: 'max', valor: 25, margem: 10 },
  notas_lancadas_pct: { label: 'Notas lançadas (%)', tipo: 'min', valor: 95, margem: 5 },
  faltas_por_aluno: { label: 'Faltas por aluno (média)', tipo: 'max', valor: 5, margem: 2 },
  risco_alto_pct: { label: 'Alunos em risco alto (%)', tipo: 'max', valor: 10, margem: 5 },
});

const CREATE_METAS = `CREATE TABLE IF NOT EXISTS bi_metas (
  chave VARCHAR(40) NOT NULL PRIMARY KEY,
  valor DECIMAL(8,2) NOT NULL,
  margem DECIMAL(8,2) NOT NULL,
  actualizado_por INT NULL,
  actualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`;

const CREATE_DECISOES = `CREATE TABLE IF NOT EXISTS bi_decisoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tipo VARCHAR(20) NOT NULL,
  usuario_id INT NOT NULL,
  titulo VARCHAR(255) NOT NULL,
  valor_inicial DECIMAL(10,2) NOT NULL,
  criado_por INT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bi_decisoes_criado (criado_em),
  INDEX idx_bi_decisoes_usuario (usuario_id)
)`;

let tabelasProntas = null;
function garantirTabelas() {
  if (!tabelasProntas) {
    tabelasProntas = Promise.all([db.query(CREATE_METAS), db.query(CREATE_DECISOES)])
      .catch((error) => { tabelasProntas = null; throw error; });
  }
  return tabelasProntas;
}

async function obterMetas() {
  const metas = JSON.parse(JSON.stringify(METAS_PADRAO));
  try {
    await garantirTabelas();
    const [rows] = await db.query('SELECT chave, valor, margem FROM bi_metas');
    for (const r of rows) {
      if (metas[r.chave]) {
        metas[r.chave].valor = Number(r.valor);
        metas[r.chave].margem = Number(r.margem);
      }
    }
  } catch (error) {
    console.error('[AI decisão] Metas indisponíveis, a usar as de omissão:', error.code || error.message);
  }
  return metas;
}

function validarMetas(entrada) {
  const limpas = {};
  for (const [chave, v] of Object.entries(entrada || {})) {
    if (!METAS_PADRAO[chave]) throw Object.assign(new Error(`Meta desconhecida: ${chave}`), { status: 400 });
    const valor = Number(v && v.valor);
    const margem = v && v.margem !== undefined ? Number(v.margem) : METAS_PADRAO[chave].margem;
    const tecto = chave === 'faltas_por_aluno' ? 100 : 100;
    if (!Number.isFinite(valor) || valor < 0 || valor > tecto || !Number.isFinite(margem) || margem < 0 || margem > 100) {
      throw Object.assign(new Error(`Valor inválido para «${METAS_PADRAO[chave].label}».`), { status: 400 });
    }
    limpas[chave] = { valor: round1(valor), margem: round1(margem) };
  }
  if (!Object.keys(limpas).length) throw Object.assign(new Error('Indique pelo menos uma meta.'), { status: 400 });
  return limpas;
}

async function guardarMetas(entrada, userId) {
  const limpas = validarMetas(entrada);
  await garantirTabelas();
  for (const [chave, v] of Object.entries(limpas)) {
    await db.query(
      `INSERT INTO bi_metas (chave, valor, margem, actualizado_por) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE valor = VALUES(valor), margem = VALUES(margem), actualizado_por = VALUES(actualizado_por)`,
      [chave, v.valor, v.margem, userId || null]
    );
  }
  return obterMetas();
}

/** verde: cumpre a meta; amarelo: dentro da margem; vermelho: fora. */
function semaforo(valor, meta) {
  if (valor === null || valor === undefined || !meta) return null;
  const v = Number(valor);
  if (meta.tipo === 'max') {
    if (v <= meta.valor) return 'verde';
    return v <= meta.valor + meta.margem ? 'amarelo' : 'vermelho';
  }
  if (v >= meta.valor) return 'verde';
  return v >= meta.valor - meta.margem ? 'amarelo' : 'vermelho';
}

function descreverMeta(meta) {
  const n = Number(meta.valor).toLocaleString('pt-PT', { maximumFractionDigits: 1 });
  return meta.tipo === 'max' ? `meta: até ${n}` : `meta: pelo menos ${n}`;
}

// ---------------------------------------------------------------------------
// 3. Índice de risco do aluno (0–100), explicável
// ---------------------------------------------------------------------------

const RISCO_ALTO = 50;
const RISCO_MEDIO = 25;

function limiteFaltas(aulasPorSemana) {
  if (aulasPorSemana <= 1) return 3;
  if (aulasPorSemana === 2) return 4;
  return 5;
}

/**
 * Componentes (somados, até 100):
 *  - negativas actuais: 15 por disciplina (até 45)
 *  - perto do mínimo (até 10 % da escala acima): 5 por disciplina (até 15)
 *  - tendência: média a descer entre os dois últimos trimestres com notas
 *    (≥ 10 % da escala: 20; ≥ 5 %: 10)
 *  - faltas injustificadas face ao limite da disciplina
 *    (≥ limite: 20; ≥ 75 %: 12; ≥ 50 %: 6)
 */
function calcularRiscoAluno(student, faltasPorDisciplina = new Map(), aulasPorDisciplina = new Map()) {
  const minimo = minimoDaClasse(student.classe);
  const maximo = maximoDaClasse(student.classe);
  const margem = maximo * 0.1;
  const motivos = [];
  let pontos = 0;

  const actuais = (student.disciplinas || [])
    .map((d) => ({ disciplina: d.disciplina, media: mediaActual(d) }))
    .filter((d) => d.media !== null);
  const negativas = actuais.filter((d) => d.media < minimo);
  const perto = actuais.filter((d) => d.media >= minimo && d.media < minimo + margem);
  if (negativas.length) {
    pontos += Math.min(45, negativas.length * 15);
    motivos.push(`${negativas.length} negativa(s): ${negativas.map((d) => d.disciplina).join(', ')}`);
  }
  if (perto.length) {
    pontos += Math.min(15, perto.length * 5);
    motivos.push(`${perto.length} perto do mínimo`);
  }

  const tri = [1, 2, 3].map((t) => alunoNoTrimestre(student, t)).filter(Boolean);
  let quedaPct = null;
  if (tri.length >= 2) {
    const [a, b] = tri.slice(-2);
    quedaPct = a.mediaPct - b.mediaPct;
    if (quedaPct >= 10) { pontos += 20; motivos.push(`média a descer ${round1(quedaPct)} pontos percentuais`); }
    else if (quedaPct >= 5) { pontos += 10; motivos.push(`média a descer ${round1(quedaPct)} pontos percentuais`); }
  }

  let piorRacio = 0;
  let piorDisciplina = null;
  for (const d of student.disciplinas || []) {
    const injust = faltasPorDisciplina.get(d.disciplina_id) || 0;
    if (!injust) continue;
    const limite = limiteFaltas(aulasPorDisciplina.get(d.disciplina_id) || 0);
    const racio = injust / limite;
    if (racio > piorRacio) { piorRacio = racio; piorDisciplina = `${d.disciplina} (${injust}/${limite})`; }
  }
  if (piorRacio >= 1) { pontos += 20; motivos.push(`faltas no limite: ${piorDisciplina}`); }
  else if (piorRacio >= 0.75) { pontos += 12; motivos.push(`faltas perto do limite: ${piorDisciplina}`); }
  else if (piorRacio >= 0.5) { pontos += 6; motivos.push(`faltas a subir: ${piorDisciplina}`); }

  const indice = Math.min(100, pontos);
  return {
    matricula_id: student.matricula_id,
    aluno: student.aluno,
    turma: student.turma,
    turma_id: student.turma_id,
    classe: student.classe,
    indice,
    nivel: indice >= RISCO_ALTO ? 'alto' : indice >= RISCO_MEDIO ? 'médio' : 'baixo',
    negativas: negativas.length,
    media_geral: actuais.length ? round1(media(actuais.map((d) => d.media))) : null,
    escala_maxima: maximo,
    motivos: motivos.join('; ') || 'sem sinais de risco',
  };
}

const SQL_FALTAS_INJUSTIFICADAS = `SELECT f.matricula_id, f.disciplina_id,
         SUM(CASE WHEN f.justificativa IS NULL OR f.justificativa = '' THEN 1 ELSE 0 END) AS injustificadas
  FROM faltas f
  INNER JOIN matriculas m ON m.id = f.matricula_id AND m.status = 'ativa'
  GROUP BY f.matricula_id, f.disciplina_id`;

const SQL_AULAS_POR_SEMANA = `SELECT turma_id, disciplina_id, COUNT(*) AS aulas
  FROM horarios GROUP BY turma_id, disciplina_id`;

function calcularRiscos(students, faltasRows = [], aulasRows = []) {
  const faltas = new Map();
  for (const r of faltasRows) {
    const k = Number(r.matricula_id);
    if (!faltas.has(k)) faltas.set(k, new Map());
    faltas.get(k).set(Number(r.disciplina_id), Number(r.injustificadas) || 0);
  }
  const aulas = new Map();
  for (const r of aulasRows) {
    const k = Number(r.turma_id);
    if (!aulas.has(k)) aulas.set(k, new Map());
    aulas.get(k).set(Number(r.disciplina_id), Number(r.aulas) || 0);
  }
  return students
    .map((s) => calcularRiscoAluno(s, faltas.get(Number(s.matricula_id)), aulas.get(Number(s.turma_id))))
    .sort((a, b) => b.indice - a.indice || String(a.aluno).localeCompare(String(b.aluno)));
}

// ---------------------------------------------------------------------------
// Filtros do painel
// ---------------------------------------------------------------------------

function lerFiltros(query = {}) {
  const num = (v, min, max) => {
    const n = Number.parseInt(v, 10);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  return {
    trimestre: num(query.trimestre, 1, 3),
    classe: num(query.classe, 0, 13),
    curso_id: num(query.curso_id, 1, 1e9),
  };
}

function filtrarAlunos(students, filtros = {}) {
  return students.filter((s) =>
    (filtros.classe === null || filtros.classe === undefined || Number(s.classe) === filtros.classe) &&
    (filtros.curso_id === null || filtros.curso_id === undefined || Number(s.curso_id) === filtros.curso_id));
}

function descreverFiltros(filtros = {}, cursos = []) {
  const partes = [];
  if (filtros.trimestre) partes.push(`${filtros.trimestre}.º trimestre`);
  if (filtros.classe !== null && filtros.classe !== undefined) partes.push(`${filtros.classe}.ª classe`);
  if (filtros.curso_id) {
    const c = cursos.find((x) => Number(x.id) === filtros.curso_id);
    partes.push(c ? `curso de ${c.nome}` : 'curso escolhido');
  }
  return partes.join(' · ');
}

// ---------------------------------------------------------------------------
// 4. Seguimento das decisões
// ---------------------------------------------------------------------------

/**
 * Regista cada alerta enviado como decisão e devolve as decisões com o id
 * (para fotografar os alunos abrangidos e medir depois o impacto).
 */
async function registarDecisoes(alertas, adminId) {
  const validas = (alertas || []).filter((a) => Number.isFinite(Number(a.valor_inicial)));
  if (!validas.length) return [];
  await garantirTabelas();
  const registadas = [];
  for (const a of validas) {
    const [r] = await db.query(
      'INSERT INTO bi_decisoes (tipo, usuario_id, titulo, valor_inicial, criado_por) VALUES (?, ?, ?, ?, ?)',
      [a.tipo, a.usuario_id, String(a.titulo).slice(0, 255), Number(a.valor_inicial), adminId || null]
    );
    registadas.push({ id: r.insertId, tipo: a.tipo, usuario_id: a.usuario_id, turma_ids: a.turma_ids || [] });
  }
  return registadas;
}

async function listarDecisoes(dias = 60, limite = 30) {
  try {
    await garantirTabelas();
    const [rows] = await db.query(
      `SELECT d.id, d.tipo, d.usuario_id, u.nome AS destinatario, u.role, u.curso_coordenado, u.nivel_coordenado,
              d.titulo, d.valor_inicial, d.criado_em
       FROM bi_decisoes d LEFT JOIN usuarios u ON u.id = d.usuario_id
       WHERE d.criado_em >= (NOW() - INTERVAL ${Number(dias)} DAY)
       ORDER BY d.criado_em DESC LIMIT ${Number(limite)}`
    );
    return rows;
  } catch (error) {
    console.error('[AI decisão] Seguimento indisponível:', error.code || error.message);
    return [];
  }
}

function estadoDecisao(inicial, actual) {
  if (actual === null || actual === undefined) return 'sem dados';
  if (Number(actual) === 0) return 'resolvido';
  if (Number(actual) < Number(inicial)) return 'a melhorar';
  if (Number(actual) > Number(inicial)) return 'piorou';
  return 'sem alteração';
}

module.exports = {
  METAS_PADRAO,
  RISCO_ALTO,
  RISCO_MEDIO,
  SQL_FALTAS_INJUSTIFICADAS,
  SQL_AULAS_POR_SEMANA,
  mediaDoTrimestre,
  mediaTrimestralCompleta,
  mediaActual,
  alunoNoTrimestre,
  resumoTrimestres,
  calcularEvolucao,
  obterMetas,
  guardarMetas,
  validarMetas,
  semaforo,
  descreverMeta,
  calcularRiscoAluno,
  calcularRiscos,
  lerFiltros,
  filtrarAlunos,
  descreverFiltros,
  registarDecisoes,
  listarDecisoes,
  estadoDecisao,
};

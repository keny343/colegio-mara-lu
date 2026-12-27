/**
 * Impacto das decisões (alertas enviados pela direcção).
 *
 * No momento do envio guarda-se uma «fotografia» de cada aluno: os abrangidos
 * pelo alerta (alunos com negativas nas turmas do destinatário) e os restantes
 * (grupo de referência). Mais tarde compara-se o estado actual dos mesmos
 * alunos com o da fotografia: variação dos abrangidos, variação da referência
 * e a diferença entre as duas (diferença das diferenças).
 *
 * É uma medida observacional: mostra se os abrangidos evoluíram melhor do que
 * os restantes, não prova que foi por causa do alerta.
 */
const db = require('../../config/database');
const analytics = require('./ai.analytics');
const decision = require('./ai.decision');

const CREATE = `CREATE TABLE IF NOT EXISTS bi_decisoes_fotografia (
  decisao_id INT NOT NULL,
  matricula_id INT NOT NULL,
  grupo VARCHAR(12) NOT NULL,
  media_pct DECIMAL(6,2) NOT NULL,
  negativas INT NOT NULL,
  PRIMARY KEY (decisao_id, matricula_id),
  INDEX idx_bi_foto_grupo (decisao_id, grupo)
)`;

let pronta = null;
function garantirTabela() {
  if (!pronta) pronta = db.query(CREATE).catch((e) => { pronta = null; throw e; });
  return pronta;
}

// Carregado só quando é preciso (evita dependência circular com ai.metrics).
const matriz = () => require('./ai.metrics').loadStudentAcademicMatrix();

/** Guarda a fotografia das decisões de risco acabadas de registar. */
async function fotografarDecisoes(registadas = []) {
  const deRisco = registadas.filter((d) => d.tipo === 'risco' && (d.turma_ids || []).length);
  if (!deRisco.length) return 0;
  await garantirTabela();
  const students = await matriz();
  let total = 0;
  for (const d of deRisco) {
    const linhas = analytics.fotografar(students, d.turma_ids);
    if (!linhas.length) continue;
    await db.query(
      'INSERT IGNORE INTO bi_decisoes_fotografia (decisao_id, matricula_id, grupo, media_pct, negativas) VALUES ?',
      [linhas.map((l) => [d.id, l.matricula_id, l.grupo, l.media_pct, l.negativas])]
    );
    total += linhas.length;
  }
  return total;
}

/** Impacto de cada decisão recente e do conjunto. */
async function impactoDecisoes(dias = 120) {
  const decisoes = (await decision.listarDecisoes(dias, 50)).filter((d) => d.tipo === 'risco');
  if (!decisoes.length) return { decisoes: [], global: null, nota: 'Ainda não há alertas de risco enviados.' };
  await garantirTabela();
  const ids = decisoes.map((d) => Number(d.id));
  const [fotos] = await db.query(
    `SELECT decisao_id, matricula_id, grupo, media_pct, negativas FROM bi_decisoes_fotografia WHERE decisao_id IN (${ids.map(() => '?').join(',')})`,
    ids
  );
  const students = await matriz();
  const actual = new Map(students.map(analytics.situacaoActual).filter(Boolean)
    .map((a) => [Number(a.matricula_id), { media_pct: a.media_pct, negativas: a.negativas }]));

  const porDecisao = new Map();
  for (const f of fotos) {
    const k = Number(f.decisao_id);
    if (!porDecisao.has(k)) porDecisao.set(k, []);
    porDecisao.get(k).push(f);
  }
  const lista = decisoes.map((d) => {
    const foto = porDecisao.get(Number(d.id)) || [];
    return {
      id: d.id,
      destinatario: d.destinatario || `Utilizador #${d.usuario_id}`,
      titulo: d.titulo,
      enviado_em: d.criado_em,
      com_fotografia: foto.length > 0,
      ...(foto.length ? analytics.impactoDecisao(foto, actual) : { leitura: 'enviado antes da medição de impacto (sem fotografia inicial)' }),
    };
  });

  // Global: cada aluno conta uma vez, pela fotografia mais antiga em que foi abrangido.
  const primeira = new Map();
  for (const d of [...decisoes].reverse()) {
    for (const f of porDecisao.get(Number(d.id)) || []) {
      const k = Number(f.matricula_id);
      const atual = primeira.get(k);
      if (!atual || (atual.grupo === 'referencia' && f.grupo === 'tratado')) primeira.set(k, f);
    }
  }
  const global = primeira.size ? analytics.impactoDecisao([...primeira.values()], actual) : null;
  return {
    decisoes: lista,
    global,
    nota: 'Comparação observacional: os alunos abrangidos com os restantes, entre o envio do alerta e agora. Mostra a tendência, não prova a causa.',
  };
}

module.exports = { fotografarDecisoes, impactoDecisoes, garantirTabela };

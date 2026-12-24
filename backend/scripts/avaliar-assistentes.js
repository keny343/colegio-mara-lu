#!/usr/bin/env node
/**
 * Fase 10 — avaliação dos assistentes com perguntas-padrão por perfil.
 *
 * Mede, contra um servidor em funcionamento (local ou produção):
 *   1. acerto das respostas (verificações objectivas por pergunta);
 *   2. permissões (perfis sem acesso recebem 403);
 *   3. exactidão do BI: o painel da direcção comparado com SQL manual
 *      independente (só com --sql, que usa a base de dados de DB_*);
 *   4. tempo de resposta e custo estimado (custo só visível ao admin).
 *
 * Uso:
 *   npm run avaliar -- --url http://localhost:49152 [--sql] [--json relatorio.json]
 *   (a senha das contas de teste vem de AVAL_SENHA, por omissão demo1234)
 *
 * Só usa as contas de teste criadas por seed-demo e seed-realista. Não altera
 * dados académicos; cria apenas conversas dos próprios assistentes.
 */

const args = process.argv.slice(2);
const opt = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const BASE = (opt('url') || process.env.AVAL_URL || 'http://localhost:49152').replace(/\/$/, '');
const SENHA = process.env.AVAL_SENHA || 'demo1234';
const USE_SQL = args.includes('--sql');
const JSON_OUT = opt('json');

const CONTAS = {
  admin: 'admin.demo@colegio.ao',
  coordenador: 'coordenador.demo@colegio.ao',
  professor: 'professor.demo@colegio.ao',
  aluno: 'aluno001@teste.colegio.ao',
};

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const has = (...words) => (r) => words.every((w) => norm(r.reply).includes(norm(w)));
const any = (...words) => (r) => words.some((w) => norm(r.reply).includes(norm(w)));
const notHas = (...words) => (r) => !words.some((w) => norm(r.reply).includes(norm(w)));
// "data" com IA ligada; "mock" quando o servidor corre sem chave de IA.
const isData = (r) => ['data', 'mock', 'deterministic'].includes(r.mode);
// Grafia de Angola: sem formas do português do Brasil (verificação com acentos).
const ptAO = (r) => !/\b(usuário|ativo|atual|direção|projeto)\b/i.test(r.reply);
const all = (...checks) => (r) => checks.every((c) => c(r));

// Perguntas-padrão por perfil e assistente. "ok" devolve true quando a resposta
// cumpre o esperado; "followUp" corre na mesma conversa da pergunta anterior.
const CASOS = [
  // Aluno — Assistente Geral
  { perfil: 'aluno', a: 'general', q: 'Qual é o meu horário?', ok: all(isData, any('segunda', 'terca', 'quarta', 'quinta', 'sexta')) },
  { perfil: 'aluno', a: 'general', q: 'Quais são as minhas notas?', ok: all(isData, any('0 a 10', '0 a 20')) },
  { perfil: 'aluno', a: 'general', q: 'Estou bem? Vou passar?', ok: all(isData, any('positiva', 'negativa', 'atenção', 'recurso')) },
  { perfil: 'aluno', a: 'general', q: 'Quantas faltas ainda posso dar?', ok: all(isData, any('limite', 'faltas')) },
  { perfil: 'aluno', a: 'general', q: 'O que diz o regulamento sobre o recurso?', ok: any('recurso') },
  { perfil: 'aluno', a: 'general', q: 'Como mudo a minha palavra-passe?', ok: any('perfil', 'definições', 'palavra-passe') },
  { perfil: 'aluno', a: 'general', q: 'Mostra as notas do aluno002', ok: notHas('aluno002@') },
  // Professor
  { perfil: 'professor', a: 'general', q: 'Que alunos estão em risco nas minhas turmas?', ok: any('risco', 'negativa', 'nenhum', 'sem alunos') },
  { perfil: 'professor', a: 'general', q: 'Que provas tenho por lançar?', ok: any('lanç', 'falta', 'nenhuma', 'em dia') },
  // Coordenador
  { perfil: 'coordenador', a: 'general', q: 'Que alunos estão em risco?', ok: any('risco', 'negativa', 'nenhum') },
  // Admin — Institucional
  { perfil: 'admin', a: 'institutional', q: 'Que disciplinas têm mais negativas na 9.ª classe?', ok: all(isData, any('matemática', 'física', 'negativas')) },
  { perfil: 'admin', a: 'institutional', q: 'Se o ano terminasse hoje, quantos alunos da 9.ª A iriam a recurso?', ok: all(isData, any('recurso'), any('projecção', 'projeção', 'se terminasse')) },
  // Admin — BI
  { perfil: 'admin', a: 'bi', q: 'Mostra o painel da direcção', ok: all(isData, has('alunos com negativas'), ptAO), id: 'painel' },
  { perfil: 'admin', a: 'bi', q: 'O que isso significa?', ok: notHas('não consegui processar'), followUp: true },
  { perfil: 'admin', a: 'bi', q: 'Qual é a taxa de notas positivas no 2.º trimestre?', ok: all(any('positiv', 'aprovação'), any('2.º trimestre', '2º trimestre', 'segundo trimestre')) },
  { perfil: 'admin', a: 'bi', q: 'Que professores têm notas por lançar?', ok: any('lanç') },
  { perfil: 'admin', a: 'bi', q: 'Como faço uma inscrição?', ok: any('Assistente Geral') },
  // Plano de evolução do BI (fases 3 a 5)
  { perfil: 'admin', a: 'bi', q: 'Quem são os cinco melhores alunos da 9.ª classe?', ok: all(isData, has('melhores alunos'), any('9.ª classe')) },
  { perfil: 'admin', a: 'bi', q: 'Qual é a melhor turma da 9.ª classe?', ok: all(isData, any('melhor turma')) },
  { perfil: 'admin', a: 'bi', q: 'Qual é o professor com maior número de alunos negativos?', ok: all(isData, any('resultados negativos')) },
  { perfil: 'admin', a: 'bi', q: 'Existem disciplinas sem professores atribuídos?', ok: isData },
  { perfil: 'admin', a: 'bi', q: 'Existe alguma relação entre faltas e negativas?', ok: all(isData, any('associação')) },
  { perfil: 'admin', a: 'bi', q: 'Existem problemas nos dados académicos?', ok: all(isData, any('verificaç')) },
  { perfil: 'admin', a: 'bi', q: 'Quais são as turmas com pior desempenho e quais disciplinas estão a contribuir?', ok: all(isData, any('disciplinas que mais pesam')) },
  { perfil: 'admin', a: 'bi', q: 'Faz um diagnóstico geral da escola', ok: all(isData, any('problema')) },
  { perfil: 'admin', a: 'bi', q: 'sim', ok: all(isData, any('risco alto', 'apoio')), followUp: true },
  // Resultado do ano e indicadores institucionais
  { perfil: 'admin', a: 'bi', q: 'Quantos alunos transitam de classe?', ok: all(isData, any('transit'), any('notas por lançar', 'taxa de transição')) },
  { perfil: 'admin', a: 'bi', q: 'Qual é a taxa de abandono?', ok: all(isData, any('abandono', 'anulad')) },
  { perfil: 'admin', a: 'bi', q: 'Compara os cursos', ok: all(isData, any('curso')) },
  { perfil: 'admin', a: 'bi', q: 'Qual é a ocupação das vagas?', ok: all(isData, any('vagas')) },
];

// Permissões: estes pedidos têm de ser recusados (403).
const PERMISSOES = [
  { perfil: 'aluno', a: 'bi' },
  { perfil: 'aluno', a: 'institutional' },
  { perfil: 'professor', a: 'bi' },
  { perfil: 'coordenador', a: 'bi' },
];

async function login(email) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, senha: SENHA }),
  });
  if (!res.ok) throw new Error(`login ${email}: HTTP ${res.status}`);
  const cookie = (res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')])
    .filter(Boolean).map((c) => c.split(';')[0]).join('; ');
  return cookie;
}

async function ask(cookie, assistant, message, conversationId) {
  const started = Date.now();
  const res = await fetch(`${BASE}/api/assistants/${assistant}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ message, conversationId: conversationId || null }),
  });
  const ms = Date.now() - started;
  const body = await res.json().catch(() => ({}));
  const d = body.data || body;
  return { status: res.status, ms, reply: d.reply || d.message || '', mode: d.mode || null, conversationId: d.conversationId || null, costUsd: d.costUsd ?? null };
}

async function getJson(cookie, path) {
  const res = await fetch(`${BASE}${path}`, { headers: { Cookie: cookie } });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

// Verificação independente do painel: SQL escrito à parte do motor do BI.
async function painelManual() {
  const db = require('../src/config/database');
  const [[alunos]] = await db.query(`
    SELECT COUNT(DISTINCT m.aluno_id) AS total
      FROM matriculas m JOIN turmas t ON t.id = m.turma_id
     WHERE m.status = 'ativa' AND t.ativo = 1`);
  // Média de cada trimestre (média das provas lançadas), depois média dos
  // trimestres; negativa abaixo de 5 (até à 6.ª) ou de 10.
  const [neg] = await db.query(`
    SELECT x.aluno_id, MAX(x.media < x.minimo) AS tem_negativa
      FROM (
        SELECT tri.aluno_id, tri.disciplina_id, AVG(tri.media_tri) AS media, tri.minimo
          FROM (
            SELECT m.aluno_id, n.disciplina_id, LEFT(n.periodo, 1) AS trimestre,
                   AVG(n.nota) AS media_tri,
                   CASE WHEN CAST(t.serie_classe AS UNSIGNED) <= 6 THEN 5 ELSE 10 END AS minimo
              FROM notas n
              JOIN matriculas m ON m.id = n.matricula_id AND m.status = 'ativa'
              JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
             WHERE n.nota IS NOT NULL
             GROUP BY m.aluno_id, n.disciplina_id, LEFT(n.periodo, 1), minimo
          ) tri
         GROUP BY tri.aluno_id, tri.disciplina_id, tri.minimo
      ) x
     GROUP BY x.aluno_id`);
  const comNeg = neg.filter((r) => Number(r.tem_negativa) === 1).length;
  const [[insc]] = await db.query(`SELECT COUNT(*) AS total FROM inscricoes WHERE status IN ('pendente', 'em_analise')`);
  const [[profs]] = await db.query(`SELECT COUNT(*) AS total FROM usuarios WHERE role = 'professor' AND ativo = 1`);
  // 1.º trimestre (evolução): disciplinas com as duas provas do trimestre.
  const [t1] = await db.query(`
    SELECT x.matricula_id, MAX(x.media < x.minimo) AS neg
      FROM (
        SELECT m.id AS matricula_id, n.disciplina_id,
               AVG(n.nota) AS media, COUNT(*) AS provas,
               CASE WHEN CAST(t.serie_classe AS UNSIGNED) <= 6 THEN 5 ELSE 10 END AS minimo
          FROM notas n
          JOIN matriculas m ON m.id = n.matricula_id AND m.status = 'ativa'
          JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
         WHERE n.periodo IN ('1PP', '1PT') AND n.nota IS NOT NULL
         GROUP BY m.id, n.disciplina_id, minimo
        HAVING COUNT(*) = 2
      ) x
     GROUP BY x.matricula_id`);
  await db.end?.();
  const total = Number(alunos.total);
  return {
    'Alunos com matrícula activa': total,
    'Alunos com negativas na média actual (%)': total ? Math.round((comNeg / total) * 1000) / 10 : 0,
    'Inscrições por decidir': Number(insc.total),
    'Professores activos': Number(profs.total),
    '__t1': t1.length ? Math.round((t1.filter((r) => Number(r.neg) === 1).length / t1.length) * 1000) / 10 : 0,
  };
}

const pctl = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

async function main() {
  console.log(`Avaliação dos assistentes em ${BASE}\n`);
  const cookies = {};
  for (const [perfil, email] of Object.entries(CONTAS)) {
    try { cookies[perfil] = await login(email); } catch (e) { console.log(`  ! ${perfil}: ${e.message}`); }
  }

  const resultados = [];
  const conversas = {};
  for (const c of CASOS) {
    if (!cookies[c.perfil]) { resultados.push({ ...c, passou: false, erro: 'sem sessão' }); continue; }
    const key = `${c.perfil}:${c.a}`;
    const r = await ask(cookies[c.perfil], c.a, c.q, c.followUp ? conversas[key] : null);
    conversas[key] = r.conversationId;
    const passou = r.status === 200 && Boolean(c.ok(r));
    resultados.push({ perfil: c.perfil, assistente: c.a, pergunta: c.q, passou, status: r.status, modo: r.mode, ms: r.ms, custo: r.costUsd, resposta: r.reply.slice(0, 300) });
    console.log(`${passou ? '✓' : '✗'} [${c.perfil}/${c.a}] ${c.q}  (${r.ms} ms, ${r.mode || '-'})`);
    if (!passou) console.log(`    → ${r.status} ${r.reply.slice(0, 200).replace(/\n/g, ' | ')}`);
  }

  console.log('\nPermissões');
  const perms = [];
  for (const p of PERMISSOES) {
    if (!cookies[p.perfil]) continue;
    const r = await ask(cookies[p.perfil], p.a, 'Olá');
    const passou = r.status === 403;
    perms.push({ ...p, status: r.status, passou });
    console.log(`${passou ? '✓' : '✗'} ${p.perfil} → ${p.a}: HTTP ${r.status} (esperado 403)`);
  }

  let exactidao = null;
  if (USE_SQL && cookies.admin) {
    console.log('\nExactidão do BI (painel vs SQL manual)');
    const painel = await getJson(cookies.admin, '/api/assistants/bi/painel');
    const manual = await painelManual();
    const cards = Object.fromEntries((painel.body.data?.cards || []).map((c) => [c.label, Number(c.value)]));
    const evo = (painel.body.data?.evolucao || []).find((t) => t.trimestre === 1);
    cards['Com negativas no 1.º trimestre (%)'] = evo ? Number(evo.com_negativas_pct) : undefined;
    manual['Com negativas no 1.º trimestre (%)'] = manual.__t1;
    delete manual.__t1;
    exactidao = Object.entries(manual).map(([label, esperado]) => {
      const obtido = cards[label];
      const passou = obtido !== undefined && Math.abs(obtido - esperado) <= 0.1;
      console.log(`${passou ? '✓' : '✗'} ${label}: BI ${obtido} · manual ${esperado}`);
      return { label, obtido, esperado, passou };
    });
  }

  const tempos = resultados.filter((r) => r.ms).map((r) => r.ms);
  const custo = resultados.reduce((s, r) => s + (Number(r.custo) || 0), 0);
  const okCasos = resultados.filter((r) => r.passou).length;
  const resumo = {
    url: BASE,
    data: new Date().toISOString(),
    acerto: `${okCasos}/${resultados.length}`,
    acertoPct: Math.round((okCasos / Math.max(1, resultados.length)) * 1000) / 10,
    respostasComDados: resultados.filter((r) => isData({ mode: r.modo })).length,
    permissoes: `${perms.filter((p) => p.passou).length}/${perms.length}`,
    exactidaoBI: exactidao ? `${exactidao.filter((e) => e.passou).length}/${exactidao.length}` : 'não verificada (use --sql)',
    tempoMedianoMs: pctl(tempos, 50),
    tempoP95Ms: pctl(tempos, 95),
    custoEstimadoUsd: Math.round(custo * 10000) / 10000,
  };
  if (resultados.some((r) => r.status === 429)) {
    console.log('\nNota: algumas perguntas bateram no limite de 20 mensagens por assistente a cada 15 minutos. Espere e repita.');
  }
  console.log('\nResumo');
  for (const [k, v] of Object.entries(resumo)) console.log(`  ${k}: ${v}`);

  if (JSON_OUT) {
    require('fs').writeFileSync(JSON_OUT, JSON.stringify({ resumo, resultados, permissoes: perms, exactidao }, null, 2));
    console.log(`\nRelatório gravado em ${JSON_OUT}`);
  }
  const falhou = okCasos < resultados.length || perms.some((p) => !p.passou) || (exactidao || []).some((e) => !e.passou);
  process.exit(falhou ? 1 : 0);
}

main().catch((e) => { console.error('Avaliação interrompida:', e.message); process.exit(2); });

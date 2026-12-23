/**
 * BI — Fase 3: métricas académicas, docentes, de turmas, faltas, inscrições,
 * capacidade e qualidade dos dados.
 *
 * Regras comuns (iguais ao resto do catálogo):
 *  - SQL fixo e só de leitura; os cálculos são feitos aqui, no backend.
 *  - Notas oficiais: média trimestral só com parcial e trimestral lançadas;
 *    a média do aluno numa disciplina é a média dos trimestres fechados.
 *  - Escalas separadas: 0–10 (até à 6.ª, mínimo 5) e 0–20 (mínimo 10); para
 *    ordenar alunos de classes diferentes usa-se a percentagem da escala.
 *  - Professores pela atribuição real (turma_professores).
 */
const decision = require('./ai.decision');
const institutional = require('./ai.metrics.institutional');

const minimoDaClasse = (classe) => (Number(classe) <= 6 ? 5 : 10);
const maximoDaClasse = (classe) => (Number(classe) <= 6 ? 10 : 20);
const r1 = (v) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10) / 10);
const pct = (parte, total) => (total > 0 ? r1((parte / total) * 100) : null);
const media = (vs) => (vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null);

const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[ºª]/g, '').replace(/[^a-z0-9 .-]/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------
// Leitura da pergunta (filtros)
// ---------------------------------------------------------------------------

const NUMEROS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20 };

function extrairClasse(question) {
  const m = norm(question).match(/\b(1[0-3]|[0-9])\s*\.?\s*a?\s*classe\b/);
  return m ? Number(m[1]) : null;
}

function extrairTopN(question, padrao = 10) {
  const n = norm(question);
  const m = n.match(/\b(?:top|os|as|primeiros?|melhores|piores|ultimos?)\s+(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte)\b/) ||
    n.match(/\b(\d{1,2}|cinco|dez|tres)\s+(?:melhores|piores|alunos|turmas|professores)\b/);
  if (!m) return padrao;
  const v = /\d/.test(m[1]) ? Number(m[1]) : NUMEROS[m[1]];
  return v >= 1 && v <= 50 ? v : padrao;
}

function extrairTrimestres(question) {
  const n = norm(question);
  const nomes = { primeiro: 1, segundo: 2, terceiro: 3 };
  const achados = [...n.matchAll(/\b(primeiro|segundo|terceiro|[123])\s*o?\s*(?:trimestre)?\b/g)]
    .map((m) => (nomes[m[1]] || Number(m[1])))
    .filter((v) => v >= 1 && v <= 3);
  if (/\btrimestre/.test(n) && achados.length) return [...new Set(achados)];
  return [];
}

/** Turma citada pelo nome ("9.ª A", "10 INF-A"), entre as turmas existentes. */
function extrairTurma(question, turmas) {
  const q = norm(question).replace(/[ .]/g, '');
  const ordenadas = [...turmas].sort((a, b) => String(b).length - String(a).length);
  return ordenadas.find((t) => {
    const k = norm(t).replace(/[ .]/g, '');
    return k.length >= 2 && q.includes(k);
  }) || null;
}

/** Aluno citado pelo nome (pelo menos dois nomes, ou um nome único). */
function extrairAluno(question, alunos) {
  const q = ` ${norm(question)} `;
  let melhor = null;
  let pontos = 0;
  for (const a of alunos) {
    const partes = norm(a.aluno).split(' ').filter((p) => p.length >= 3);
    const encontradas = partes.filter((p) => q.includes(` ${p} `)).length;
    if (encontradas >= Math.min(2, partes.length) && encontradas > pontos) { melhor = a; pontos = encontradas; }
  }
  return melhor;
}

function escopo(matrix, question) {
  const classe = extrairClasse(question);
  const turma = extrairTurma(question, [...new Set(matrix.map((s) => s.turma))]);
  const alunos = matrix.filter((s) => (classe === null || Number(s.classe) === classe) && (!turma || s.turma === turma));
  const partes = [];
  if (turma) partes.push(turma);
  else if (classe !== null) partes.push(`${classe}.ª classe`);
  return { alunos, classe, turma, descricao: partes.join(' · ') };
}

// ---------------------------------------------------------------------------
// Situação académica oficial de cada aluno
// ---------------------------------------------------------------------------

/** Médias oficiais por disciplina (trimestres fechados) e por trimestre. */
function situacaoAluno(st, trimestres = [1, 2, 3]) {
  const minimo = minimoDaClasse(st.classe);
  const maximo = maximoDaClasse(st.classe);
  const disciplinas = (st.disciplinas || []).map((d) => {
    const porTri = {};
    for (const t of [1, 2, 3]) porTri[t] = decision.mediaTrimestralCompleta(d, t);
    const usadas = trimestres.map((t) => porTri[t]).filter((v) => v !== null);
    const m = usadas.length ? Math.round(media(usadas) * 10) / 10 : null;
    return { disciplina_id: d.disciplina_id, disciplina: d.disciplina, porTri, media: m };
  });
  const comMedia = disciplinas.filter((d) => d.media !== null);
  const geral = comMedia.length ? media(comMedia.map((d) => d.media)) : null;
  const porTrimestre = {};
  for (const t of [1, 2, 3]) {
    const vs = disciplinas.map((d) => d.porTri[t]).filter((v) => v !== null);
    porTrimestre[t] = vs.length ? { media: media(vs), negativas: vs.filter((v) => v < minimo).length, pct: (media(vs) / maximo) * 100 } : null;
  }
  return {
    matricula_id: st.matricula_id,
    aluno: st.aluno,
    turma: st.turma,
    turma_id: st.turma_id,
    classe: st.classe,
    minimo,
    maximo,
    disciplinas,
    avaliadas: comMedia.length,
    incompletas: disciplinas.length - comMedia.length,
    media_geral: geral === null ? null : r1(geral),
    media_pct: geral === null ? null : r1((geral / maximo) * 100),
    negativas: comMedia.filter((d) => d.media < minimo),
    positivas: comMedia.filter((d) => d.media >= minimo),
    porTrimestre,
  };
}

const escala = (s) => `${String(s.media_geral).replace('.', ',')} / ${s.maximo}`;

// ---------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------

const SQL_PROFESSORES = `SELECT u.id AS professor_id, u.nome AS professor,
         tp.turma_id, t.nome AS turma, tp.disciplina_id, d.nome AS disciplina
  FROM usuarios u
  LEFT JOIN turma_professores tp ON tp.professor_id = u.id
  LEFT JOIN turmas t ON t.id = tp.turma_id AND t.ativo = 1
  LEFT JOIN disciplinas d ON d.id = tp.disciplina_id
  WHERE u.role = 'professor' AND u.ativo = 1`;

const SQL_TEMPOS = `SELECT h.turma_id, h.disciplina_id, COUNT(*) AS tempos
  FROM horarios h GROUP BY h.turma_id, h.disciplina_id`;

const SQL_FALTAS_ALUNO = `SELECT f.matricula_id,
         COUNT(*) AS faltas,
         SUM(CASE WHEN f.justificativa IS NULL OR f.justificativa = '' THEN 1 ELSE 0 END) AS injustificadas
  FROM faltas f
  INNER JOIN matriculas m ON m.id = f.matricula_id AND m.status = 'ativa'
  GROUP BY f.matricula_id`;

const SQL_FALTAS_MES = `SELECT DATE_FORMAT(f.data_falta, '%Y-%m') AS mes,
         COUNT(*) AS faltas,
         SUM(CASE WHEN f.justificativa IS NULL OR f.justificativa = '' THEN 1 ELSE 0 END) AS injustificadas,
         SUM(CASE WHEN f.data_falta > CURDATE() THEN 1 ELSE 0 END) AS futuras
  FROM faltas f
  INNER JOIN matriculas m ON m.id = f.matricula_id AND m.status = 'ativa'
  WHERE f.data_falta IS NOT NULL
  GROUP BY DATE_FORMAT(f.data_falta, '%Y-%m')
  ORDER BY mes`;

const SQL_INSCRICOES = `SELECT i.id, i.aluno_id, i.ano_letivo, i.status, i.data_inscricao, i.data_atualizacao,
         s.nome AS classe, s.curso, a.nome AS aluno,
         (SELECT COUNT(*) FROM matriculas mx WHERE mx.aluno_id = i.aluno_id AND mx.ano_letivo = i.ano_letivo) AS matriculas
  FROM inscricoes i
  LEFT JOIN series s ON s.id = i.serie_id
  LEFT JOIN alunos a ON a.id = i.aluno_id`;

const SQL_CURRICULO_SEM_PROFESSOR = `SELECT t.id AS turma_id, t.nome AS turma, d.id AS disciplina_id, d.nome AS disciplina
  FROM turmas t
  INNER JOIN disciplinas d ON d.ativo = 1 AND (d.curso_id = t.curso_id OR d.curso_id IS NULL)
  LEFT JOIN turma_professores tp ON tp.turma_id = t.id AND tp.disciplina_id = d.id
  WHERE t.ativo = 1
    AND EXISTS (SELECT 1 FROM disciplina_classes dc WHERE dc.disciplina_id = d.id AND dc.serie_classe = t.serie_classe)
    AND tp.id IS NULL
  ORDER BY t.serie_classe, t.nome, d.nome`;

const QUALIDADE = [
  { chave: 'alunos_sem_matricula', titulo: 'Alunos sem matrícula activa', gravidade: 'média',
    // Candidatos com inscrição por decidir, rejeitada ou cancelada não contam,
    // nem contas desactivadas (arquivadas): é normal não terem matrícula.
    sql: `SELECT a.nome AS exemplo FROM alunos a
          LEFT JOIN usuarios u ON u.id = a.usuario_id
          WHERE (u.id IS NULL OR u.ativo = 1)
            AND NOT EXISTS (SELECT 1 FROM matriculas m WHERE m.aluno_id = a.id AND m.status = 'ativa')
            AND NOT EXISTS (SELECT 1 FROM inscricoes i WHERE i.aluno_id = a.id
                            AND i.status IN ('pendente', 'em_analise', 'rejeitada', 'cancelada'))` },
  { chave: 'matriculas_sem_aluno', titulo: 'Matrículas sem aluno associado', gravidade: 'alta',
    sql: `SELECT CONCAT('matrícula #', m.id) AS exemplo FROM matriculas m
          LEFT JOIN alunos a ON a.id = m.aluno_id WHERE a.id IS NULL` },
  { chave: 'matriculas_turma_invalida', titulo: 'Matrículas activas em turmas inexistentes ou inactivas', gravidade: 'alta',
    sql: `SELECT CONCAT('matrícula #', m.id) AS exemplo FROM matriculas m
          LEFT JOIN turmas t ON t.id = m.turma_id
          WHERE m.status = 'ativa' AND (t.id IS NULL OR t.ativo = 0)` },
  { chave: 'alunos_varias_matriculas', titulo: 'Alunos com mais de uma matrícula activa', gravidade: 'alta',
    sql: `SELECT a.nome AS exemplo FROM matriculas m INNER JOIN alunos a ON a.id = m.aluno_id
          WHERE m.status = 'ativa' GROUP BY m.aluno_id, a.nome HAVING COUNT(*) > 1` },
  { chave: 'alunos_sem_avaliacoes', titulo: 'Alunos activos sem nenhuma nota', gravidade: 'média',
    sql: `SELECT a.nome AS exemplo FROM matriculas m INNER JOIN alunos a ON a.id = m.aluno_id
          INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
          WHERE m.status = 'ativa' AND NOT EXISTS (SELECT 1 FROM notas n WHERE n.matricula_id = m.id)` },
  { chave: 'notas_fora_escala', titulo: 'Notas fora da escala da classe', gravidade: 'alta',
    sql: `SELECT CONCAT(a.nome, ' — ', d.nome, ' ', n.periodo, ': ', n.nota) AS exemplo FROM notas n
          INNER JOIN matriculas m ON m.id = n.matricula_id INNER JOIN turmas t ON t.id = m.turma_id
          INNER JOIN alunos a ON a.id = m.aluno_id INNER JOIN disciplinas d ON d.id = n.disciplina_id
          WHERE n.nota < 0 OR n.nota > (CASE WHEN t.serie_classe <= 6 THEN 10 ELSE 20 END)` },
  { chave: 'notas_duplicadas', titulo: 'Notas repetidas (mesmo aluno, disciplina e prova)', gravidade: 'alta',
    sql: `SELECT CONCAT('matrícula #', n.matricula_id, ' — ', n.periodo) AS exemplo FROM notas n
          GROUP BY n.matricula_id, n.disciplina_id, n.periodo HAVING COUNT(*) > 1` },
  { chave: 'turmas_sem_professores', titulo: 'Turmas activas sem nenhum professor atribuído', gravidade: 'alta',
    sql: `SELECT t.nome AS exemplo FROM turmas t
          WHERE t.ativo = 1 AND NOT EXISTS (SELECT 1 FROM turma_professores tp WHERE tp.turma_id = t.id)` },
  { chave: 'turmas_sem_alunos', titulo: 'Turmas activas sem alunos', gravidade: 'baixa',
    sql: `SELECT t.nome AS exemplo FROM turmas t
          WHERE t.ativo = 1 AND NOT EXISTS (SELECT 1 FROM matriculas m WHERE m.turma_id = t.id AND m.status = 'ativa')` },
  { chave: 'professores_sem_atribuicoes', titulo: 'Professores activos sem turmas atribuídas', gravidade: 'baixa',
    sql: `SELECT u.nome AS exemplo FROM usuarios u
          WHERE u.role = 'professor' AND u.ativo = 1
            AND NOT EXISTS (SELECT 1 FROM turma_professores tp WHERE tp.professor_id = u.id)` },
  { chave: 'disciplinas_sem_turma', titulo: 'Disciplinas activas sem nenhuma turma atribuída', gravidade: 'baixa',
    sql: `SELECT d.nome AS exemplo FROM disciplinas d
          WHERE d.ativo = 1 AND NOT EXISTS (SELECT 1 FROM turma_professores tp WHERE tp.disciplina_id = d.id)` },
  { chave: 'alunos_duplicados', titulo: 'Possíveis alunos duplicados (mesmo nome e data de nascimento)', gravidade: 'média',
    sql: `SELECT a.nome AS exemplo FROM alunos a WHERE a.data_nascimento IS NOT NULL
          GROUP BY a.nome, a.data_nascimento HAVING COUNT(*) > 1` },
  { chave: 'alunos_sem_dados', titulo: 'Alunos sem data de nascimento', gravidade: 'baixa',
    sql: `SELECT a.nome AS exemplo FROM alunos a WHERE a.data_nascimento IS NULL` },
  { chave: 'faltas_futuras', titulo: 'Faltas com data futura', gravidade: 'média',
    sql: `SELECT CONCAT(a.nome, ' — ', DATE_FORMAT(f.data_falta, '%d/%m/%Y')) AS exemplo FROM faltas f
          INNER JOIN matriculas m ON m.id = f.matricula_id INNER JOIN alunos a ON a.id = m.aluno_id
          WHERE m.status = 'ativa' AND f.data_falta > CURDATE()` },
];

// ---------------------------------------------------------------------------
// Métricas
// ---------------------------------------------------------------------------

function build({ analyticsDb, timeout, loadStudentAcademicMatrix, loadTrimestreOutcomes }) {
  const query = (sql) => analyticsDb.query({ sql, timeout }).then(([rows]) => rows);
  const periodo = (desc, base) => (desc ? `${desc} · ${base}` : base);

  return {
    ranking_alunos: {
      id: 'ranking_alunos',
      name: 'Ranking de alunos',
      description: 'Ordena os alunos pela média oficial (trimestres fechados) ou pelo número de negativas ou positivas, por turma ou classe.',
      formula: 'média de cada disciplina = média das médias trimestrais completas; média do aluno = média das disciplinas; ordenação em % da escala (0–10 ou 0–20)',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'trimestres fechados do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const n = norm(question);
        const sc = escopo(await loadStudentAcademicMatrix(), question);
        const tri = extrairTrimestres(question);
        const lista = sc.alunos.map((s) => situacaoAluno(s, tri.length ? tri : [1, 2, 3])).filter((s) => s.avaliadas > 0);
        if (!lista.length) return { insufficientData: true, cards: [], rows: [] };
        const modo = /\bmais negativas?\b|\bmaior numero de negativas\b/.test(n) ? 'negativas'
          : /\bmais positivas?\b/.test(n) ? 'positivas'
            : /\b(piores?|mais fracos?|ultimos?)\b/.test(n) ? 'piores' : 'melhores';
        const top = extrairTopN(question, 10);
        const ordenado = [...lista].sort((a, b) => {
          if (modo === 'negativas') return b.negativas.length - a.negativas.length || a.media_pct - b.media_pct;
          if (modo === 'positivas') return b.positivas.length - a.positivas.length || b.media_pct - a.media_pct;
          if (modo === 'piores') return a.media_pct - b.media_pct;
          return b.media_pct - a.media_pct;
        }).slice(0, top);
        const titulo = { melhores: 'Melhores alunos', piores: 'Alunos com média mais baixa', negativas: 'Alunos com mais negativas', positivas: 'Alunos com mais positivas' }[modo];
        const triTxt = tri.length ? tri.map((t) => `${t}.º`).join(' e ') + ' trimestre' : 'trimestres fechados';
        return {
          period: periodo(sc.descricao, triTxt),
          individualData: true,
          cards: [
            { label: 'Alunos avaliados', value: lista.length },
            { label: 'Mostrados', value: ordenado.length },
            { label: 'Alunos com disciplinas incompletas', value: lista.filter((s) => s.incompletas > 0).length },
          ],
          chart: { type: 'bar', title: `${titulo} (${modo === 'negativas' || modo === 'positivas' ? 'nº de disciplinas' : '% da escala'})`, dataKey: 'valor', nameKey: 'etiqueta',
            data: ordenado.map((s) => ({ etiqueta: s.aluno, valor: modo === 'negativas' ? s.negativas.length : modo === 'positivas' ? s.positivas.length : s.media_pct })) },
          table: {
            columns: [
              { key: 'posicao', label: '#' }, { key: 'aluno', label: 'Aluno' }, { key: 'turma', label: 'Turma' },
              { key: 'media', label: 'Média' }, { key: 'negativas', label: 'Negativas' }, { key: 'disciplinas_negativas', label: 'Disciplinas com negativa' },
            ],
            rows: ordenado.map((s, i) => ({
              posicao: i + 1, aluno: s.aluno, turma: s.turma, media: escala(s), negativas: s.negativas.length,
              disciplinas_negativas: s.negativas.map((d) => d.disciplina).join(', ') || '—',
            })),
          },
          rows: ordenado.map((s) => ({ aluno: s.aluno, turma: s.turma, media_pct: s.media_pct, negativas: s.negativas.length })),
          insightData: { modo, titulo },
        };
      },
    },

    distribuicao_negativas: {
      id: 'distribuicao_negativas',
      name: 'Distribuição dos alunos por número de negativas',
      description: 'Quantos alunos têm 0, 1, 2, 3 ou 4 ou mais disciplinas com média oficial negativa.',
      formula: 'negativa = média da disciplina nos trimestres fechados abaixo de 5 (até à 6.ª) ou 10',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'trimestres fechados do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const sc = escopo(await loadStudentAcademicMatrix(), question);
        const lista = sc.alunos.map((s) => situacaoAluno(s)).filter((s) => s.avaliadas > 0);
        if (!lista.length) return { insufficientData: true, cards: [], rows: [] };
        const grupos = ['0', '1', '2', '3', '4 ou mais'].map((g) => ({ grupo: g, alunos: 0 }));
        for (const s of lista) grupos[Math.min(4, s.negativas.length)].alunos += 1;
        const linhas = grupos.map((g) => ({ ...g, percentagem: pct(g.alunos, lista.length) }));
        return {
          period: periodo(sc.descricao, 'trimestres fechados'),
          cards: [
            { label: 'Alunos avaliados', value: lista.length },
            { label: 'Sem negativas', value: grupos[0].alunos },
            { label: 'Com 3 ou mais negativas', value: grupos[3].alunos + grupos[4].alunos },
            { label: 'Excluídos (sem trimestre fechado)', value: sc.alunos.length - lista.length },
          ],
          chart: { type: 'bar', title: 'Alunos por número de negativas', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: `${l.grupo} negativa(s)`, valor: l.alunos })) },
          table: { columns: [{ key: 'grupo', label: 'Negativas' }, { key: 'alunos', label: 'Alunos' }, { key: 'percentagem', label: '%' }], rows: linhas },
          rows: linhas,
        };
      },
    },

    perto_da_positiva: {
      id: 'perto_da_positiva',
      name: 'Alunos perto da positiva',
      description: 'Disciplinas com média oficial negativa a menos de 10 % da escala do mínimo (ex.: entre 8 e 9,9 na escala 0–20) — os casos que um pequeno esforço resolve.',
      formula: 'mínimo − 10 % da escala ≤ média < mínimo (5/10)',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'trimestres fechados do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const sc = escopo(await loadStudentAcademicMatrix(), question);
        const casos = [];
        for (const s of sc.alunos.map((x) => situacaoAluno(x))) {
          for (const d of s.negativas) {
            if (d.media >= s.minimo - s.maximo * 0.1) casos.push({ aluno: s.aluno, turma: s.turma, disciplina: d.disciplina, media: `${String(d.media).replace('.', ',')} / ${s.maximo}`, falta: r1(s.minimo - d.media) });
          }
        }
        casos.sort((a, b) => a.falta - b.falta);
        const porDisc = new Map();
        for (const c of casos) porDisc.set(c.disciplina, (porDisc.get(c.disciplina) || 0) + 1);
        return {
          period: periodo(sc.descricao, 'trimestres fechados'),
          individualData: true,
          cards: [
            { label: 'Casos perto da positiva', value: casos.length },
            { label: 'Alunos', value: new Set(casos.map((c) => c.aluno)).size },
          ],
          chart: { type: 'bar', title: 'Casos perto da positiva por disciplina', dataKey: 'valor', nameKey: 'etiqueta', data: [...porDisc.entries()].map(([k, v]) => ({ etiqueta: k, valor: v })).sort((a, b) => b.valor - a.valor) },
          table: { columns: [{ key: 'aluno', label: 'Aluno' }, { key: 'turma', label: 'Turma' }, { key: 'disciplina', label: 'Disciplina' }, { key: 'media', label: 'Média' }, { key: 'falta', label: 'Falta para o mínimo' }], rows: casos.slice(0, 40) },
          rows: casos,
          insufficientData: false,
        };
      },
    },

    evolucao_alunos: {
      id: 'evolucao_alunos',
      name: 'Alunos que melhoraram ou pioraram',
      description: 'Compara a média de cada aluno entre dois trimestres fechados (os indicados na pergunta ou os dois últimos) e a recuperação de negativas.',
      formula: 'variação = média do trimestre final − inicial, em % da escala; melhorou ≥ +5 pp, piorou ≤ −5 pp; taxa de recuperação = disciplinas negativas no 1.º trimestre comparado que ficaram positivas / disciplinas negativas',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'dois trimestres fechados',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const n = norm(question);
        const sc = escopo(await loadStudentAcademicMatrix(), question);
        const lista = sc.alunos.map((s) => situacaoAluno(s));
        let tri = extrairTrimestres(question).sort();
        if (tri.length < 2) {
          const comDados = [1, 2, 3].filter((t) => lista.some((s) => s.porTrimestre[t]));
          tri = comDados.slice(-2);
        }
        if (tri.length < 2) return { insufficientData: true, cards: [], rows: [] };
        const [de, para] = [tri[0], tri[tri.length - 1]];
        const pares = lista.filter((s) => s.porTrimestre[de] && s.porTrimestre[para]).map((s) => ({
          aluno: s.aluno, turma: s.turma,
          antes: r1(s.porTrimestre[de].pct), depois: r1(s.porTrimestre[para].pct),
          variacao: r1(s.porTrimestre[para].pct - s.porTrimestre[de].pct),
          neg_antes: s.porTrimestre[de].negativas, neg_depois: s.porTrimestre[para].negativas,
        }));
        if (!pares.length) return { insufficientData: true, cards: [], rows: [] };
        // Recuperação: disciplina negativa no início que ficou positiva no fim.
        let negativasInicio = 0;
        let recuperadas = 0;
        for (const s of lista) {
          for (const d of s.disciplinas) {
            const a = d.porTri[de];
            const b = d.porTri[para];
            if (a === null || b === null || a >= s.minimo) continue;
            negativasInicio += 1;
            if (b >= s.minimo) recuperadas += 1;
          }
        }
        const melhoraram = pares.filter((p) => p.variacao >= 5);
        const pioraram = pares.filter((p) => p.variacao <= -5);
        const quer = /\bpior(ou|aram|ar)\b/.test(n) ? 'pioraram' : /\bmelhor(ou|aram|ar)\b/.test(n) ? 'melhoraram' : 'todos';
        const mostrar = (quer === 'pioraram' ? [...pioraram].sort((a, b) => a.variacao - b.variacao)
          : quer === 'melhoraram' ? [...melhoraram].sort((a, b) => b.variacao - a.variacao)
            : [...pares].sort((a, b) => b.variacao - a.variacao)).slice(0, extrairTopN(question, 20));
        return {
          period: periodo(sc.descricao, `do ${de}.º para o ${para}.º trimestre (só trimestres fechados)`),
          individualData: true,
          cards: [
            { label: 'Alunos comparados', value: pares.length },
            { label: 'Melhoraram (≥ 5 pp)', value: melhoraram.length },
            { label: 'Pioraram (≥ 5 pp)', value: pioraram.length },
            { label: 'Taxa de recuperação de negativas (%)', value: pct(recuperadas, negativasInicio) ?? 0 },
          ],
          chart: { type: 'bar', title: 'Variação da média (pontos percentuais)', dataKey: 'valor', nameKey: 'etiqueta', data: mostrar.map((p) => ({ etiqueta: p.aluno, valor: p.variacao })) },
          table: {
            columns: [{ key: 'aluno', label: 'Aluno' }, { key: 'turma', label: 'Turma' }, { key: 'antes', label: `${de}.º trim. (% escala)` }, { key: 'depois', label: `${para}.º trim. (% escala)` }, { key: 'variacao', label: 'Variação (pp)' }, { key: 'neg_antes', label: 'Negativas antes' }, { key: 'neg_depois', label: 'Negativas depois' }],
            rows: mostrar,
          },
          rows: pares,
          insightData: { de, para, recuperadas, negativasInicio },
        };
      },
    },

    desempenho_baixo_consistente: {
      id: 'desempenho_baixo_consistente',
      name: 'Alunos com desempenho consistentemente baixo',
      description: 'Alunos com média negativa em todos os trimestres fechados (pelo menos dois), ou negativos na mesma disciplina em todos esses trimestres.',
      formula: 'média geral do trimestre < mínimo em todos os trimestres fechados (≥ 2), ou disciplina negativa em todos',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'trimestres fechados do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const sc = escopo(await loadStudentAcademicMatrix(), question);
        const casos = [];
        for (const s of sc.alunos.map((x) => situacaoAluno(x))) {
          const fechados = [1, 2, 3].filter((t) => s.porTrimestre[t]);
          if (fechados.length < 2) continue;
          const geralSempre = fechados.every((t) => s.porTrimestre[t].media < s.minimo);
          const discSempre = s.disciplinas.filter((d) => {
            const vs = fechados.map((t) => d.porTri[t]);
            return vs.every((v) => v !== null && v < s.minimo);
          });
          if (geralSempre || discSempre.length) {
            casos.push({ aluno: s.aluno, turma: s.turma, trimestres: fechados.length, media_geral_negativa: geralSempre ? 'sim' : 'não', disciplinas: discSempre.map((d) => d.disciplina).join(', ') || '—', n: discSempre.length });
          }
        }
        casos.sort((a, b) => (b.media_geral_negativa === 'sim') - (a.media_geral_negativa === 'sim') || b.n - a.n);
        return {
          period: periodo(sc.descricao, 'trimestres fechados (pelo menos dois)'),
          individualData: true,
          cards: [{ label: 'Alunos', value: casos.length }, { label: 'Com média geral negativa em todos', value: casos.filter((c) => c.media_geral_negativa === 'sim').length }],
          chart: null,
          table: { columns: [{ key: 'aluno', label: 'Aluno' }, { key: 'turma', label: 'Turma' }, { key: 'trimestres', label: 'Trimestres fechados' }, { key: 'media_geral_negativa', label: 'Média geral sempre negativa' }, { key: 'disciplinas', label: 'Disciplinas sempre negativas' }], rows: casos.slice(0, 40) },
          rows: casos,
        };
      },
    },

    evolucao_aluno: {
      id: 'evolucao_aluno',
      name: 'Evolução de um aluno',
      description: 'Médias de um aluno por disciplina em cada trimestre fechado, comparadas com a média da turma.',
      formula: 'média trimestral = (parcial + trimestral) / 2; média da turma = média dos colegas com o trimestre fechado na mesma disciplina',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'trimestres fechados do ano lectivo',
      chart: 'line',
      keywords: [],
      async run(question) {
        const matrix = await loadStudentAcademicMatrix();
        const alvo = extrairAluno(question, matrix);
        if (!alvo) {
          return { insufficientData: true, cards: [], rows: [], extra: { precisa: 'Indique o nome do aluno (pelo menos dois nomes), por exemplo «evolução do aluno Maria Cassoma».' } };
        }
        const s = situacaoAluno(alvo);
        const colegas = matrix.filter((x) => x.turma_id === alvo.turma_id && x.matricula_id !== alvo.matricula_id);
        const linhas = s.disciplinas.map((d) => {
          const turmaMedia = (t) => {
            const vs = colegas.map((c) => (c.disciplinas || []).find((x) => x.disciplina_id === d.disciplina_id))
              .filter(Boolean).map((x) => decision.mediaTrimestralCompleta(x, t)).filter((v) => v !== null);
            return vs.length ? r1(media(vs)) : null;
          };
          return { disciplina: d.disciplina, t1: r1(d.porTri[1]), t2: r1(d.porTri[2]), t3: r1(d.porTri[3]), media: d.media, turma: turmaMedia(3) ?? turmaMedia(2) ?? turmaMedia(1) };
        });
        return {
          period: `${alvo.aluno} · ${alvo.turma} · escala 0–${s.maximo}`,
          individualData: true,
          cards: [
            { label: 'Média geral', value: s.media_geral ?? 0 },
            { label: 'Disciplinas negativas', value: s.negativas.length },
            { label: 'Disciplinas incompletas', value: s.incompletas },
          ],
          chart: { type: 'line', title: `Média de ${alvo.aluno} por trimestre`, dataKey: 'valor', nameKey: 'etiqueta',
            data: [1, 2, 3].filter((t) => s.porTrimestre[t]).map((t) => ({ etiqueta: `${t}.º trimestre`, valor: r1(s.porTrimestre[t].media) })) },
          table: { columns: [{ key: 'disciplina', label: 'Disciplina' }, { key: 't1', label: '1.º trim.' }, { key: 't2', label: '2.º trim.' }, { key: 't3', label: '3.º trim.' }, { key: 'media', label: 'Média' }, { key: 'turma', label: 'Média da turma (último trim.)' }], rows: linhas },
          rows: linhas,
        };
      },
    },

    ranking_turmas: {
      id: 'ranking_turmas',
      name: 'Ranking das turmas',
      description: 'Compara as turmas (todas ou de uma classe/curso) pela média oficial, pela percentagem de alunos sem negativas e pelo número de alunos com negativas.',
      formula: 'por aluno: média das disciplinas nos trimestres fechados; por turma: média dos alunos (% da escala), % de alunos sem negativas e alunos com pelo menos uma negativa',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'trimestres fechados do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const n = norm(question);
        const classe = extrairClasse(question);
        const tri = extrairTrimestres(question);
        const matrix = (await loadStudentAcademicMatrix()).filter((s) => classe === null || Number(s.classe) === classe);
        const g = new Map();
        for (const s of matrix.map((x) => situacaoAluno(x, tri.length ? tri : [1, 2, 3]))) {
          const t = g.get(s.turma) || { turma: s.turma, classe: s.classe, alunos: 0, avaliados: 0, comNeg: 0, soma: 0, incompletos: 0 };
          t.alunos += 1;
          if (s.incompletas) t.incompletos += 1;
          if (s.avaliadas) { t.avaliados += 1; t.soma += s.media_pct; if (s.negativas.length) t.comNeg += 1; }
          g.set(s.turma, t);
        }
        const linhas = [...g.values()].filter((t) => t.avaliados).map((t) => ({
          turma: t.turma, classe: t.classe, alunos: t.alunos, media_pct: r1(t.soma / t.avaliados),
          sem_negativas_pct: pct(t.avaliados - t.comNeg, t.avaliados), com_negativas: t.comNeg, alunos_com_provas_em_falta: t.incompletos,
        }));
        if (!linhas.length) return { insufficientData: true, cards: [], rows: [] };
        const porNegativas = /\b(mais negativas|com negativas|mais reprova)/.test(n);
        const pior = /\b(pior|piores|mais fraca|mais fracas|ultima|mais negativas)\b/.test(n);
        linhas.sort((a, b) => (porNegativas ? b.com_negativas - a.com_negativas || a.media_pct - b.media_pct
          : pior ? a.media_pct - b.media_pct : b.media_pct - a.media_pct));
        // Turmas com menos de 5 alunos avaliados vão para o fim: amostra pequena.
        const MIN = 5;
        const grandes = linhas.filter((l) => l.alunos >= MIN);
        if (grandes.length) {
          const pequenas = linhas.filter((l) => l.alunos < MIN).map((l) => ({ ...l, turma: `${l.turma} (poucos alunos)` }));
          linhas.splice(0, linhas.length, ...grandes, ...pequenas);
        }
        linhas.forEach((l, i) => { l.posicao = i + 1; });
        const triTxt = tri.length ? tri.map((t) => `${t}.º`).join(' e ') + ' trimestre' : 'trimestres fechados';
        return {
          period: classe !== null ? `${classe}.ª classe · ${triTxt}` : triTxt,
          cards: [
            { label: porNegativas ? 'Turma com mais alunos com negativas' : pior ? 'Turma com média mais baixa' : 'Melhor turma', value: linhas[0].turma },
            { label: 'Média da turma (% da escala)', value: linhas[0].media_pct },
            { label: 'Alunos sem negativas (%)', value: linhas[0].sem_negativas_pct },
            { label: 'Turmas comparadas', value: linhas.length },
          ],
          chart: { type: 'bar', title: porNegativas ? 'Alunos com negativas por turma' : 'Média por turma (% da escala)', dataKey: 'valor', nameKey: 'etiqueta',
            data: linhas.map((l) => ({ etiqueta: l.turma, valor: porNegativas ? l.com_negativas : l.media_pct })) },
          table: { columns: [
            { key: 'posicao', label: '#' }, { key: 'turma', label: 'Turma' }, { key: 'alunos', label: 'Alunos' }, { key: 'media_pct', label: 'Média (% escala)' },
            { key: 'sem_negativas_pct', label: 'Sem negativas (%)' }, { key: 'com_negativas', label: 'Com negativas' }, { key: 'alunos_com_provas_em_falta', label: 'Com provas em falta' },
          ], rows: linhas },
          rows: linhas,
        };
      },
    },

    professores_resumo: {
      id: 'professores_resumo',
      name: 'Professores: carga, lançamentos e resultados',
      description: 'Por professor (atribuição real): turmas, disciplinas, tempos lectivos por semana, alunos avaliados, notas lançadas e em falta, % de resultados negativos e média das suas turmas.',
      formula: 'tempos = aulas no horário das turmas/disciplinas atribuídas; negativos = resultados trimestrais completos abaixo do mínimo / completos; média em % da escala',
      source: 'turma_professores, horarios, notas, matriculas, turmas',
      period: 'situação actual do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const n = norm(question);
        const [atrib, tempos, outcomes, lancRows] = await Promise.all([
          query(SQL_PROFESSORES), query(SQL_TEMPOS), loadTrimestreOutcomes(), query(institutional.SQL_LANCAMENTOS),
        ]);
        const temposMap = new Map(tempos.map((t) => [`${t.turma_id}|${t.disciplina_id}`, Number(t.tempos) || 0]));
        const prof = new Map();
        for (const a of atrib) {
          if (!prof.has(a.professor_id)) prof.set(a.professor_id, { professor: a.professor, turmas: new Set(), disciplinas: new Set(), pares: 0, tempos: 0 });
          const p = prof.get(a.professor_id);
          if (a.turma_id && a.turma) {
            p.turmas.add(a.turma);
            p.disciplinas.add(a.disciplina);
            p.pares += 1;
            p.tempos += temposMap.get(`${a.turma_id}|${a.disciplina_id}`) || 0;
          }
        }
        const res = new Map();
        for (const o of outcomes) {
          if (o.professor_id == null) continue;
          if (!res.has(o.professor_id)) res.set(o.professor_id, { alunos: new Set(), completos: 0, negativos: 0, incompletos: 0, somaPct: 0 });
          const r = res.get(o.professor_id);
          r.alunos.add(o.matricula_id);
          if (!o.completo) { r.incompletos += 1; continue; }
          r.completos += 1;
          r.somaPct += o.media_percentual;
          if (o.situacao === 'reprovado') r.negativos += 1;
        }
        const lanc = institutional.calcularLancamentos(lancRows || []);
        let linhas = [...prof.entries()].map(([id, p]) => {
          const r = res.get(id) || { alunos: new Set(), completos: 0, negativos: 0, incompletos: 0, somaPct: 0 };
          const emFalta = lanc.filter((l) => Number(l.professor_id) === Number(id)).reduce((s, l) => s + l.em_falta, 0);
          return {
            professor: p.professor, turmas: p.turmas.size, disciplinas: [...p.disciplinas].join(', ') || '—', tempos_semana: p.tempos,
            alunos: r.alunos.size, resultados_completos: r.completos, incompletos: r.incompletos,
            negativos_pct: pct(r.negativos, r.completos), media_pct: r.completos ? r1(r.somaPct / r.completos) : null,
            notas_em_falta: emFalta,
          };
        });
        const ordem = /\bmais turmas|carga|mais aulas|mais tempos\b/.test(n) ? 'carga'
          : /\b(negativ|reprova|pior)/.test(n) ? 'negativos'
            : /\b(por lancar|em falta|pendente)/.test(n) ? 'falta' : 'nome';
        linhas = linhas.sort((a, b) => (ordem === 'carga' ? b.tempos_semana - a.tempos_semana || b.turmas - a.turmas
          : ordem === 'negativos' ? (b.negativos_pct ?? -1) - (a.negativos_pct ?? -1)
            : ordem === 'falta' ? b.notas_em_falta - a.notas_em_falta : String(a.professor).localeCompare(String(b.professor))));
        const semTurmas = linhas.filter((l) => l.turmas === 0).length;
        return {
          cards: [
            { label: 'Professores activos', value: linhas.length },
            { label: 'Sem turmas atribuídas', value: semTurmas },
            { label: 'Tempos lectivos por semana (total)', value: linhas.reduce((s, l) => s + l.tempos_semana, 0) },
          ],
          chart: { type: 'bar', title: ordem === 'negativos' ? 'Resultados negativos por professor (%)' : 'Tempos lectivos por semana', dataKey: 'valor', nameKey: 'etiqueta',
            data: linhas.map((l) => ({ etiqueta: l.professor, valor: ordem === 'negativos' ? (l.negativos_pct ?? 0) : l.tempos_semana })) },
          table: {
            columns: [
              { key: 'professor', label: 'Professor' }, { key: 'turmas', label: 'Turmas' }, { key: 'tempos_semana', label: 'Tempos/semana' },
              { key: 'alunos', label: 'Alunos' }, { key: 'negativos_pct', label: 'Negativos (%)' }, { key: 'media_pct', label: 'Média (% escala)' },
              { key: 'notas_em_falta', label: 'Notas em falta' }, { key: 'disciplinas', label: 'Disciplinas' },
            ],
            rows: linhas,
          },
          rows: linhas,
          insightData: { ordem },
        };
      },
    },

    cobertura_docente: {
      id: 'cobertura_docente',
      name: 'Cobertura docente',
      description: 'Disciplinas do currículo de cada turma (pelas classes configuradas) sem professor atribuído, turmas sem professores e professores sem turmas.',
      formula: 'currículo = disciplinas activas do curso da turma (ou gerais) configuradas para a classe; em falta = sem atribuição em turma_professores',
      source: 'turmas, disciplinas, disciplina_classes, turma_professores, usuarios',
      period: 'situação actual',
      chart: 'bar',
      keywords: [],
      async run() {
        const [semProf, atrib] = await Promise.all([query(SQL_CURRICULO_SEM_PROFESSOR), query(SQL_PROFESSORES)]);
        const porTurma = new Map();
        for (const r of semProf) porTurma.set(r.turma, [...(porTurma.get(r.turma) || []), r.disciplina]);
        const profSem = [...new Set(atrib.filter((a) => !a.turma_id).map((a) => a.professor))];
        const linhas = [...porTurma.entries()].map(([turma, ds]) => ({ turma, em_falta: ds.length, disciplinas: ds.join(', ') }));
        return {
          cards: [
            { label: 'Disciplinas sem professor (turma × disciplina)', value: semProf.length },
            { label: 'Turmas com falhas', value: linhas.length },
            { label: 'Professores sem turmas', value: profSem.length },
          ],
          chart: { type: 'bar', title: 'Disciplinas sem professor por turma', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: l.turma, valor: l.em_falta })) },
          table: { columns: [{ key: 'turma', label: 'Turma' }, { key: 'em_falta', label: 'Em falta' }, { key: 'disciplinas', label: 'Disciplinas sem professor' }], rows: linhas },
          rows: linhas,
          insightData: { profSem },
        };
      },
    },

    completude_avaliacoes: {
      id: 'completude_avaliacoes',
      name: 'Completude das avaliações por turma',
      description: 'Resultados aluno × disciplina × trimestre com as duas provas lançadas (completos) e em falta, por turma, nos trimestres já iniciados.',
      formula: 'completos / (completos + incompletos) × 100; o trimestre só conta depois de a turma o começar',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'trimestres já iniciados',
      chart: 'bar',
      keywords: [],
      async run() {
        const outcomes = await loadTrimestreOutcomes();
        const g = new Map();
        for (const o of outcomes) {
          const t = g.get(o.turma) || { turma: o.turma, completos: 0, incompletos: 0, alunos_incompletos: new Set() };
          if (o.completo) t.completos += 1; else { t.incompletos += 1; t.alunos_incompletos.add(o.matricula_id); }
          g.set(o.turma, t);
        }
        const linhas = [...g.values()].map((t) => ({ turma: t.turma, completos: t.completos, incompletos: t.incompletos, alunos_com_falta: t.alunos_incompletos.size, completude: pct(t.completos, t.completos + t.incompletos) }))
          .sort((a, b) => (a.completude ?? 0) - (b.completude ?? 0));
        if (!linhas.length) return { insufficientData: true, cards: [], rows: [] };
        const c = linhas.reduce((s, l) => s + l.completos, 0);
        const i = linhas.reduce((s, l) => s + l.incompletos, 0);
        return {
          cards: [
            { label: 'Resultados completos', value: c },
            { label: 'Resultados incompletos', value: i },
            { label: 'Completude (%)', value: pct(c, c + i) ?? 0 },
            { label: 'Notas fora da escala ignoradas', value: outcomes.notasForaDaEscala || 0 },
          ],
          chart: { type: 'bar', title: 'Completude por turma (%)', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: l.turma, valor: l.completude })) },
          table: { columns: [{ key: 'turma', label: 'Turma' }, { key: 'completos', label: 'Completos' }, { key: 'incompletos', label: 'Incompletos' }, { key: 'alunos_com_falta', label: 'Alunos com provas em falta' }, { key: 'completude', label: 'Completude (%)' }], rows: linhas },
          rows: linhas,
        };
      },
    },

    faltas_e_resultados: {
      id: 'faltas_e_resultados',
      name: 'Relação entre faltas e resultados',
      description: 'Compara grupos de alunos por número de faltas injustificadas: percentagem com negativas e média. Mostra associação, não causa.',
      formula: 'grupos 0, 1–2, 3–5, 6+ faltas injustificadas; negativa = disciplina com média oficial abaixo do mínimo',
      source: 'faltas, matriculas, turmas, notas',
      period: 'trimestres fechados e faltas do ano',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const [matrix, faltas] = await Promise.all([loadStudentAcademicMatrix(), query(SQL_FALTAS_ALUNO)]);
        const sc = escopo(matrix, question);
        const fm = new Map(faltas.map((f) => [Number(f.matricula_id), Number(f.injustificadas) || 0]));
        const grupos = [['0', 0, 0], ['1–2', 1, 2], ['3–5', 3, 5], ['6 ou mais', 6, Infinity]].map(([g, a, b]) => ({ grupo: g, a, b, alunos: 0, comNeg: 0, soma: 0 }));
        for (const s of sc.alunos.map((x) => situacaoAluno(x)).filter((x) => x.avaliadas > 0)) {
          const f = fm.get(Number(s.matricula_id)) || 0;
          const g = grupos.find((x) => f >= x.a && f <= x.b);
          g.alunos += 1;
          g.soma += s.media_pct;
          if (s.negativas.length) g.comNeg += 1;
        }
        const linhas = grupos.filter((g) => g.alunos).map((g) => ({ grupo: g.grupo, alunos: g.alunos, com_negativas_pct: pct(g.comNeg, g.alunos), media_pct: r1(g.soma / g.alunos) }));
        if (!linhas.length) return { insufficientData: true, cards: [], rows: [] };
        return {
          period: periodo(sc.descricao, 'trimestres fechados e faltas do ano'),
          cards: linhas.map((l) => ({ label: `Com negativas — ${l.grupo} faltas (%)`, value: l.com_negativas_pct })),
          chart: { type: 'bar', title: 'Alunos com negativas por faltas injustificadas (%)', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: `${l.grupo} faltas`, valor: l.com_negativas_pct })) },
          table: { columns: [{ key: 'grupo', label: 'Faltas injustificadas' }, { key: 'alunos', label: 'Alunos' }, { key: 'com_negativas_pct', label: 'Com negativas (%)' }, { key: 'media_pct', label: 'Média (% escala)' }], rows: linhas },
          rows: linhas,
        };
      },
    },

    faltas_alunos: {
      id: 'faltas_alunos',
      name: 'Alunos com mais faltas',
      description: 'Alunos ordenados por faltas injustificadas e totais, com a evolução mensal das faltas.',
      formula: 'contagem de faltas registadas por aluno; injustificadas = sem justificação',
      source: 'faltas, matriculas, alunos, turmas',
      period: 'faltas registadas no ano lectivo',
      chart: 'line',
      keywords: [],
      async run(question) {
        const [matrix, faltas, meses] = await Promise.all([loadStudentAcademicMatrix(), query(SQL_FALTAS_ALUNO), query(SQL_FALTAS_MES)]);
        const sc = escopo(matrix, question);
        const fm = new Map(faltas.map((f) => [Number(f.matricula_id), f]));
        const linhas = sc.alunos.map((s) => {
          const f = fm.get(Number(s.matricula_id)) || { faltas: 0, injustificadas: 0 };
          return { aluno: s.aluno, turma: s.turma, faltas: Number(f.faltas) || 0, injustificadas: Number(f.injustificadas) || 0 };
        }).filter((l) => l.faltas > 0).sort((a, b) => b.injustificadas - a.injustificadas || b.faltas - a.faltas);
        const top = linhas.slice(0, extrairTopN(question, 15));
        const futuras = meses.reduce((s, m) => s + (Number(m.futuras) || 0), 0);
        return {
          period: periodo(sc.descricao, 'faltas registadas no ano lectivo'),
          individualData: true,
          cards: [
            { label: 'Alunos com faltas', value: linhas.length },
            { label: 'Faltas injustificadas', value: linhas.reduce((s, l) => s + l.injustificadas, 0) },
            { label: 'Faltas justificadas', value: linhas.reduce((s, l) => s + l.faltas - l.injustificadas, 0) },
            ...(futuras ? [{ label: 'Faltas com data futura (erro de registo)', value: futuras }] : []),
          ],
          chart: { type: 'line', title: 'Faltas por mês', dataKey: 'valor', nameKey: 'etiqueta', data: meses.map((m) => ({ etiqueta: m.mes, valor: Number(m.faltas) || 0 })) },
          table: { columns: [{ key: 'aluno', label: 'Aluno' }, { key: 'turma', label: 'Turma' }, { key: 'injustificadas', label: 'Injustificadas' }, { key: 'faltas', label: 'Total' }], rows: top },
          rows: top,
        };
      },
    },

    inscricoes_detalhe: {
      id: 'inscricoes_detalhe',
      name: 'Inscrições: estados, classes, conversão e tempo de decisão',
      description: 'Inscrições por estado, classe e curso; conversão em matrícula (mesmo aluno e ano lectivo); tempo até à decisão; pendentes mais antigas.',
      formula: 'conversão = inscrições aprovadas com matrícula do mesmo aluno no mesmo ano / aprovadas; tempo de decisão ≈ última actualização − data da inscrição (aproximado: muda com qualquer edição)',
      source: 'inscricoes, series, matriculas, alunos',
      period: 'todas as inscrições registadas',
      chart: 'bar',
      keywords: [],
      async run() {
        const rows = await query(SQL_INSCRICOES);
        if (!rows.length) return { insufficientData: true, cards: [], rows: [] };
        const conta = (st) => rows.filter((r) => r.status === st).length;
        const aprovadas = rows.filter((r) => r.status === 'aprovada');
        const convertidas = aprovadas.filter((r) => Number(r.matriculas) > 0).length;
        const decididas = rows.filter((r) => ['aprovada', 'rejeitada'].includes(r.status) && r.data_inscricao && r.data_atualizacao);
        const dias = decididas.map((r) => (new Date(r.data_atualizacao) - new Date(r.data_inscricao)) / 86400000).filter((d) => d >= 0);
        const porClasse = new Map();
        for (const r of rows) porClasse.set(r.classe || 'Sem classe', (porClasse.get(r.classe || 'Sem classe') || 0) + 1);
        const pendentes = rows.filter((r) => ['pendente', 'em_analise'].includes(r.status))
          .map((r) => ({ aluno: r.aluno || `Inscrição #${r.id}`, classe: r.classe || '—', estado: r.status === 'em_analise' ? 'em análise' : 'pendente', dias: Math.max(0, Math.floor((Date.now() - new Date(r.data_inscricao)) / 86400000)) }))
          .sort((a, b) => b.dias - a.dias);
        return {
          cards: [
            { label: 'Inscrições', value: rows.length },
            { label: 'Pendentes / em análise', value: conta('pendente') + conta('em_analise') },
            { label: 'Aprovadas', value: aprovadas.length },
            { label: 'Rejeitadas', value: conta('rejeitada') },
            { label: 'Conversão em matrícula (%)', value: pct(convertidas, aprovadas.length) ?? 0 },
            { label: 'Dias até à decisão (média, aproximado)', value: dias.length ? r1(media(dias)) : 0 },
          ],
          chart: { type: 'bar', title: 'Inscrições por classe pretendida', dataKey: 'valor', nameKey: 'etiqueta', data: [...porClasse.entries()].map(([k, v]) => ({ etiqueta: k, valor: v })) },
          table: { columns: [{ key: 'aluno', label: 'Pendentes há mais tempo' }, { key: 'classe', label: 'Classe' }, { key: 'estado', label: 'Estado' }, { key: 'dias', label: 'Dias à espera' }], rows: pendentes.slice(0, 15) },
          rows: pendentes,
          insightData: { aprovadas: aprovadas.length, convertidas },
        };
      },
    },

    capacidade_escolar: {
      id: 'capacidade_escolar',
      name: 'Capacidade e organização escolar',
      description: 'Alunos por turma (e turmas acima da média), professores por disciplina e relação alunos por professor.',
      formula: 'turma concentrada = alunos > média das turmas × 1,25 (não há lotação máxima registada por turma); rácio = alunos activos / professores com turmas',
      source: 'matriculas, turmas, turma_professores',
      period: 'situação actual',
      chart: 'bar',
      keywords: [],
      async run() {
        const [matrix, atrib] = await Promise.all([loadStudentAcademicMatrix(), query(SQL_PROFESSORES)]);
        const porTurma = new Map();
        for (const s of matrix) porTurma.set(s.turma, (porTurma.get(s.turma) || 0) + 1);
        const mediaTurma = media([...porTurma.values()]) || 0;
        const linhas = [...porTurma.entries()].map(([turma, alunos]) => ({ turma, alunos, situacao: alunos > mediaTurma * 1.25 ? 'acima da média' : 'normal' })).sort((a, b) => b.alunos - a.alunos);
        const profComTurmas = new Set(atrib.filter((a) => a.turma_id).map((a) => a.professor_id)).size;
        const porDisc = new Map();
        for (const a of atrib.filter((x) => x.disciplina)) porDisc.set(a.disciplina, new Set([...(porDisc.get(a.disciplina) || []), a.professor_id]));
        return {
          cards: [
            { label: 'Alunos por turma (média)', value: r1(mediaTurma) },
            { label: 'Turmas acima da média (> 25 %)', value: linhas.filter((l) => l.situacao !== 'normal').length },
            { label: 'Alunos por professor', value: profComTurmas ? r1(matrix.length / profComTurmas) : 0 },
            { label: 'Disciplinas com um só professor', value: [...porDisc.values()].filter((v) => v.size === 1).length },
          ],
          chart: { type: 'bar', title: 'Alunos por turma', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: l.turma, valor: l.alunos })) },
          table: { columns: [{ key: 'turma', label: 'Turma' }, { key: 'alunos', label: 'Alunos' }, { key: 'situacao', label: 'Situação' }], rows: linhas },
          rows: linhas,
        };
      },
    },

    qualidade_dados: {
      id: 'qualidade_dados',
      name: 'Qualidade dos dados',
      description: 'Verificações de integridade: matrículas, notas fora da escala ou repetidas, turmas e professores sem atribuições, possíveis duplicados, avaliações incompletas e datas impossíveis.',
      formula: 'cada verificação conta os registos que falham a regra; exemplos limitados a 3',
      source: 'alunos, matriculas, turmas, notas, faltas, turma_professores, disciplinas, usuarios',
      period: 'situação actual',
      chart: 'bar',
      keywords: [],
      async run() {
        const resultados = await Promise.all(QUALIDADE.map(async (c) => {
          try {
            const rows = await query(c.sql);
            return { verificacao: c.titulo, gravidade: c.gravidade, registos: rows.length, exemplos: rows.slice(0, 3).map((r) => r.exemplo).join('; ') || '—' };
          } catch (error) {
            return { verificacao: c.titulo, gravidade: c.gravidade, registos: null, exemplos: 'não foi possível verificar' };
          }
        }));
        const outcomes = await loadTrimestreOutcomes();
        const incompletos = outcomes.filter((o) => !o.completo).length;
        resultados.push({ verificacao: 'Avaliações incompletas (trimestres iniciados)', gravidade: 'média', registos: incompletos, exemplos: incompletos ? 'ver «completude das avaliações»' : '—' });
        const peso = { alta: 0, média: 1, baixa: 2 };
        const linhas = resultados.sort((a, b) => ((b.registos || 0) > 0) - ((a.registos || 0) > 0) || peso[a.gravidade] - peso[b.gravidade]);
        const problemas = linhas.filter((l) => (l.registos || 0) > 0);
        return {
          cards: [
            { label: 'Verificações', value: linhas.length },
            { label: 'Com problemas', value: problemas.length },
            { label: 'De gravidade alta', value: problemas.filter((p) => p.gravidade === 'alta').length },
          ],
          chart: { type: 'bar', title: 'Registos com problemas por verificação', dataKey: 'valor', nameKey: 'etiqueta', data: problemas.map((p) => ({ etiqueta: p.verificacao, valor: p.registos })) },
          table: { columns: [{ key: 'verificacao', label: 'Verificação' }, { key: 'gravidade', label: 'Gravidade' }, { key: 'registos', label: 'Registos' }, { key: 'exemplos', label: 'Exemplos' }], rows: linhas },
          rows: linhas,
        };
      },
    },
  };
}

/** Perguntas → novas métricas (antes das regras gerais do catálogo). */
function matchExtra(n) {
  const aluno = /\b(alunos?|estudantes?)\b/;
  if (/\b(qualidade dos dados|problemas nos dados|integridade|dados (inconsistentes|incorrectos|incorretos|em falta)|registos duplicados|notas fora da escala|fora da escala)\b/.test(n)) return 'qualidade_dados';
  if (/\b(completude|avaliacoes incompletas|provas em falta por turma|turmas? com (mais )?avaliacoes incompletas)\b/.test(n)) return 'completude_avaliacoes';
  if (/\b(sem professor(es)?|cobertura docente|disciplinas sem professor|turmas sem professores?|professores sem turmas?)\b/.test(n)) return 'cobertura_docente';
  if (/\b(faltas?)\b/.test(n) && /\b(negativas?|notas|resultados?|aproveitamento|relacao)\b/.test(n) && /\b(relacao|relaciona|influencia|afecta|afeta|entre|e as)\b/.test(n)) return 'faltas_e_resultados';
  if (/\b(mais faltas|faltas recorrentes|faltas injustificadas|faltam mais|evolucao das faltas|faltas por mes)\b/.test(n) && !/\bpor turma\b/.test(n)) return 'faltas_alunos';
  if (/\b(conversao|taxa de conversao|tempo (medio )?de (processamento|decisao|resposta)|inscricoes (pendentes|rejeitadas|aprovadas|por classe|por curso)|pendentes ha mais tempo)\b/.test(n)) return 'inscricoes_detalhe';
  if (/\b(capacidade|alunos por turma|turmas (cheias|lotadas|sobrelotadas)|alunos por professor|racio|concentracao)\b/.test(n)) return 'capacidade_escolar';
  if (/\bprofessor(es)?\b/.test(n) && /(carga|mais turmas|mais aulas|tempos|leccionam mais|lecionam mais|negativ|resumo|cobertura de avaliacoes|alunos avaliados|reprova)/.test(n)) return 'professores_resumo';
  if (/\bturmas?\b/.test(n) && /\b(melhor|melhores|pior|piores|ranking|mais negativas|aproveitamento|resultados|desempenho|compar\w*|mais fraca)\b/.test(n) &&
      !/\b(alunos? (da|de|do) turma|evolucao|trimestres? a trimestre|entre trimestres|incompletas|completude)\b/.test(n)) return 'ranking_turmas';
  if (/\bdisciplinas?\b/.test(n) && /\b(pior|melhor|piores|melhores|desempenho|aproveitamento|prejudic\w*|mais negativas|mais dificeis|mais dificuldades?|dificuldades?|custam mais)\b/.test(n)) return 'media_por_disciplina';
  if (/\b(evolucao|percurso|progresso|notas) (do|da|de) (aluno|aluna)\b/.test(n) || /\b(aluno|aluna) .* (evoluiu|evolucao|comparad\w* com a turma)\b/.test(n)) return 'evolucao_aluno';
  if (aluno.test(n) && /\b(consistentemente|sempre negativ|todos os trimestres|persistente|cronic)\w*/.test(n)) return 'desempenho_baixo_consistente';
  if (aluno.test(n) && /\b(melhor(ou|aram)|pior(ou|aram)|recupera\w*)\b/.test(n)) return 'evolucao_alunos';
  if (/\btaxa de recuperacao\b/.test(n)) return 'evolucao_alunos';
  if (aluno.test(n) && /\b(perto|proximos?|quase|a um passo)\b.{0,30}\b(positiva|minimo|aprovacao|passar)\b/.test(n)) return 'perto_da_positiva';
  if (/\b(distribuicao|quantos alunos tem) .*negativas\b|\bpor (numero|quantidade) de negativas\b/.test(n)) return 'distribuicao_negativas';
  if (aluno.test(n) && /\b(melhores|top|ranking|piores|mais negativas|mais positivas|maior numero de negativas|mais fracos)\b/.test(n)) return 'ranking_alunos';
  return null;
}

module.exports = { build, matchExtra, situacaoAluno, extrairTopN, extrairTrimestres, extrairTurma, extrairAluno, extrairClasse, QUALIDADE };

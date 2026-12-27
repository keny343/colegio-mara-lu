/**
 * Análise de dados avançada — funções puras (sem base de dados).
 *
 * 1. Estatística descritiva: média, mediana, desvio padrão, quartis e
 *    distribuição das notas (uma média pode esconder uma turma partida ao meio).
 * 2. Diagnóstico: correlação de Pearson e comparação de cada turma com as
 *    outras turmas da mesma classe (diferença padronizada).
 * 3. Simulação de cenários («e se…»): aplica uma hipótese às médias actuais e
 *    recalcula os indicadores com as mesmas regras do sistema.
 * 4. Impacto das decisões: antes/depois dos alunos abrangidos e de um grupo de
 *    referência (diferença das diferenças).
 * 5. Modelo preditivo experimental: regressão logística treinada com os
 *    trimestres já fechados e avaliada por validação cruzada, comparada com
 *    uma regra simples («quem teve negativa volta a ter»).
 *
 * Tudo trabalha sobre a «matriz académica» (um objecto por matrícula, com as
 * notas de cada disciplina por trimestre) e reutiliza as regras de
 * ai.decision.js: mínimo 5/10 até à 6.ª classe e 10/20 a partir da 7.ª.
 */
const decision = require('./ai.decision');
const rules = require('../../utils/academicoRules');

const r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10 + 0);
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100 + 0);
const r3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000 + 0);
const soma = (xs) => xs.reduce((a, b) => a + b, 0);
const mediaDe = (xs) => (xs.length ? soma(xs) / xs.length : null);
const maximoDaClasse = (classe) => (Number(classe) <= 6 ? 10 : 20);
const minimoDaClasse = (classe) => maximoDaClasse(classe) / 2;

// ---------------------------------------------------------------------------
// 1. Estatística descritiva
// ---------------------------------------------------------------------------

/** Quantil por interpolação linear (método 7 do R / Excel PERCENTIL). */
function quantil(ordenados, p) {
  if (!ordenados.length) return null;
  if (ordenados.length === 1) return ordenados[0];
  const pos = (ordenados.length - 1) * p;
  const base = Math.floor(pos);
  const resto = pos - base;
  const seguinte = ordenados[Math.min(base + 1, ordenados.length - 1)];
  return ordenados[base] + resto * (seguinte - ordenados[base]);
}

/** Resumo estatístico de uma lista de números (desvio padrão amostral). */
function resumoEstatistico(valores) {
  const xs = valores.filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v))).map(Number);
  const n = xs.length;
  if (!n) return { n: 0, media: null, mediana: null, desvio_padrao: null, minimo: null, maximo: null, q1: null, q3: null, amplitude_interquartil: null, coef_variacao: null };
  const ord = [...xs].sort((a, b) => a - b);
  const m = mediaDe(xs);
  const variancia = n > 1 ? soma(xs.map((x) => (x - m) ** 2)) / (n - 1) : 0;
  const dp = Math.sqrt(variancia);
  const q1 = quantil(ord, 0.25);
  const q3 = quantil(ord, 0.75);
  return {
    n,
    media: r1(m),
    mediana: r1(quantil(ord, 0.5)),
    desvio_padrao: r1(dp),
    minimo: r1(ord[0]),
    maximo: r1(ord[n - 1]),
    q1: r1(q1),
    q3: r1(q3),
    amplitude_interquartil: r1(q3 - q1),
    // Coeficiente de variação (%): dispersão relativa à média.
    coef_variacao: m ? r1((dp / m) * 100) : null,
  };
}

/** Faixas de classificação, em % da escala (servem para 0–10 e 0–20). */
const FAIXAS = Object.freeze([
  { id: 'muito_fraco', label: 'Muito fraco (< 25%)', de: 0, ate: 25 },
  { id: 'negativa', label: 'Negativa (25–49%)', de: 25, ate: 50 },
  { id: 'suficiente', label: 'Suficiente (50–69%)', de: 50, ate: 70 },
  { id: 'bom', label: 'Bom (70–84%)', de: 70, ate: 85 },
  { id: 'muito_bom', label: 'Muito bom (≥ 85%)', de: 85, ate: Infinity },
]);

/** Distribuição de valores em % da escala pelas faixas de classificação. */
function distribuicao(valoresPct) {
  const xs = valoresPct.filter((v) => v !== null && Number.isFinite(v));
  return FAIXAS.map((f) => {
    const n = xs.filter((v) => v >= f.de && v < f.ate).length;
    return { faixa: f.id, etiqueta: f.label, alunos: n, pct: xs.length ? r1((n / xs.length) * 100) : 0 };
  });
}

/**
 * Média actual de cada aluno (média das disciplinas com notas) em % da escala,
 * e o número de negativas. Mesma regra do índice de risco.
 */
function situacaoActual(st) {
  const max = maximoDaClasse(st.classe);
  const min = minimoDaClasse(st.classe);
  const medias = (st.disciplinas || []).map((d) => decision.mediaActual(d)).filter((v) => v !== null);
  if (!medias.length) return null;
  const m = mediaDe(medias);
  return {
    matricula_id: st.matricula_id,
    aluno: st.aluno,
    turma_id: st.turma_id,
    turma: st.turma,
    classe: st.classe,
    curso_id: st.curso_id,
    escala: max,
    media: m,
    media_pct: (m / max) * 100,
    negativas: medias.filter((v) => v < min).length,
    disciplinas: medias.length,
  };
}

/** Estatística descritiva do conjunto, por classe e por turma. */
function estatisticaDescritiva(students) {
  const alunos = students.map(situacaoActual).filter(Boolean);
  const pct = alunos.map((a) => a.media_pct);
  const agrupar = (chave, nome) => {
    const grupos = new Map();
    for (const a of alunos) {
      const k = a[chave];
      if (!grupos.has(k)) grupos.set(k, { id: k, nome: nome(a), alunos: [] });
      grupos.get(k).alunos.push(a);
    }
    return [...grupos.values()].map((g) => {
      const res = resumoEstatistico(g.alunos.map((a) => a.media_pct));
      const comNeg = g.alunos.filter((a) => a.negativas > 0).length;
      return {
        id: g.id,
        nome: g.nome,
        ...res,
        com_negativas: comNeg,
        com_negativas_pct: r1((comNeg / g.alunos.length) * 100),
        // Turma «partida»: dispersão alta com média aceitável (a média esconde extremos).
        heterogenea: res.n >= 5 && res.desvio_padrao >= 18,
      };
    });
  };
  // Disciplinas: estatística das médias actuais de cada aluno na disciplina.
  const porDisciplina = new Map();
  for (const st of students) {
    const max = maximoDaClasse(st.classe);
    for (const d of st.disciplinas || []) {
      const m = decision.mediaActual(d);
      if (m === null) continue;
      if (!porDisciplina.has(d.disciplina)) porDisciplina.set(d.disciplina, []);
      porDisciplina.get(d.disciplina).push({ pct: (m / max) * 100, negativa: m < max / 2 });
    }
  }
  const disciplinas = [...porDisciplina.entries()].map(([nome, vs]) => ({
    nome,
    ...resumoEstatistico(vs.map((v) => v.pct)),
    negativas_pct: r1((vs.filter((v) => v.negativa).length / vs.length) * 100),
  })).sort((a, b) => (a.media ?? 0) - (b.media ?? 0));

  return {
    unidade: '% da escala da classe (0–10 até à 6.ª, 0–20 a partir da 7.ª)',
    geral: resumoEstatistico(pct),
    distribuicao: distribuicao(pct),
    por_classe: agrupar('classe', (a) => `${a.classe}.ª classe`).sort((a, b) => a.id - b.id),
    por_turma: agrupar('turma_id', (a) => a.turma).sort((a, b) => (a.media ?? 0) - (b.media ?? 0)),
    por_disciplina: disciplinas,
    alunos: alunos.length,
  };
}

// ---------------------------------------------------------------------------
// 2. Diagnóstico
// ---------------------------------------------------------------------------

/** Correlação de Pearson entre duas listas emparelhadas. */
function pearson(xs, ys) {
  const pares = xs.map((x, i) => [Number(x), Number(ys[i])]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  const n = pares.length;
  if (n < 3) return { r: null, n, r2: null, forca: 'dados insuficientes' };
  const mx = mediaDe(pares.map((p) => p[0]));
  const my = mediaDe(pares.map((p) => p[1]));
  let sxy = 0; let sxx = 0; let syy = 0;
  for (const [x, y] of pares) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  if (sxx === 0 || syy === 0) return { r: null, n, r2: null, forca: 'sem variação' };
  const r = sxy / Math.sqrt(sxx * syy);
  // Estatística t para testar r ≠ 0 (aproximação com |t| ≥ 2 ≈ 5%).
  const t = n > 2 && Math.abs(r) < 1 ? r * Math.sqrt((n - 2) / (1 - r * r)) : null;
  return { r: r3(r), n, r2: r3(r * r), t: r2(t), significativa: t !== null && Math.abs(t) >= 2, forca: forcaCorrelacao(r) };
}

function forcaCorrelacao(r) {
  const a = Math.abs(r);
  const sentido = r < 0 ? 'negativa' : 'positiva';
  if (a < 0.1) return 'nula';
  if (a < 0.3) return `fraca ${sentido}`;
  if (a < 0.5) return `moderada ${sentido}`;
  return `forte ${sentido}`;
}

/** Faltas injustificadas por aluno (todas as disciplinas). */
function faltasPorAluno(faltasRows = []) {
  const m = new Map();
  for (const r of faltasRows) m.set(Number(r.matricula_id), (m.get(Number(r.matricula_id)) || 0) + Number(r.injustificadas || 0));
  return m;
}

/**
 * Diagnóstico do desempenho:
 *  - correlação entre faltas injustificadas e média do aluno;
 *  - turmas acima/abaixo das outras turmas da mesma classe (diferença em
 *    desvios padrão; |z| ≥ 2 é uma diferença que dificilmente é acaso);
 *  - disciplinas que mais pesam nas negativas.
 */
function diagnostico(students, faltasRows = []) {
  const alunos = students.map(situacaoActual).filter(Boolean);
  const faltas = faltasPorAluno(faltasRows);
  const pontos = alunos.map((a) => ({ aluno: a.aluno, turma: a.turma, faltas: faltas.get(Number(a.matricula_id)) || 0, media_pct: r1(a.media_pct), negativas: a.negativas }));
  const corrFaltas = pearson(pontos.map((p) => p.faltas), pontos.map((p) => p.media_pct));
  const corrNeg = pearson(pontos.map((p) => p.faltas), pontos.map((p) => p.negativas));
  const comFaltas = pontos.filter((p) => p.faltas > 0);
  const semFaltas = pontos.filter((p) => p.faltas === 0);

  // Turmas comparadas com a própria classe.
  const porClasse = new Map();
  for (const a of alunos) {
    if (!porClasse.has(a.classe)) porClasse.set(a.classe, []);
    porClasse.get(a.classe).push(a);
  }
  const turmas = [];
  for (const [classe, lista] of porClasse) {
    const turmasDaClasse = [...new Set(lista.map((a) => a.turma_id))];
    const geral = resumoEstatistico(lista.map((a) => a.media_pct));
    for (const tid of turmasDaClasse) {
      const daTurma = lista.filter((a) => a.turma_id === tid);
      const resto = lista.filter((a) => a.turma_id !== tid);
      const mt = mediaDe(daTurma.map((a) => a.media_pct));
      const comparacao = resto.length ? mediaDe(resto.map((a) => a.media_pct)) : null;
      const dp = geral.desvio_padrao || null;
      const z = comparacao !== null && dp ? (mt - comparacao) / (dp * Math.sqrt(1 / daTurma.length + 1 / resto.length)) : null;
      turmas.push({
        classe,
        turma: daTurma[0].turma,
        alunos: daTurma.length,
        media_pct: r1(mt),
        media_outras_turmas_pct: r1(comparacao),
        diferenca_pp: comparacao === null ? null : r1(mt - comparacao),
        z: r2(z),
        leitura: z === null ? 'única turma da classe' : z <= -2 ? 'abaixo das outras turmas' : z >= 2 ? 'acima das outras turmas' : 'em linha com a classe',
      });
    }
  }
  turmas.sort((a, b) => (a.z ?? 0) - (b.z ?? 0));

  // Disciplinas: quota de todas as negativas.
  const negDisc = new Map();
  let totalNeg = 0;
  for (const st of students) {
    const min = minimoDaClasse(st.classe);
    for (const d of st.disciplinas || []) {
      const m = decision.mediaActual(d);
      if (m !== null && m < min) { negDisc.set(d.disciplina, (negDisc.get(d.disciplina) || 0) + 1); totalNeg += 1; }
    }
  }
  const disciplinas = [...negDisc.entries()]
    .map(([disciplina, n]) => ({ disciplina, negativas: n, quota_pct: r1((n / totalNeg) * 100) }))
    .sort((a, b) => b.negativas - a.negativas);

  return {
    faltas_vs_media: {
      ...corrFaltas,
      media_com_faltas_pct: r1(mediaDe(comFaltas.map((p) => p.media_pct))),
      media_sem_faltas_pct: r1(mediaDe(semFaltas.map((p) => p.media_pct))),
      alunos_com_faltas: comFaltas.length,
      alunos_sem_faltas: semFaltas.length,
      pontos,
    },
    faltas_vs_negativas: corrNeg,
    turmas,
    disciplinas,
    nota: 'Correlação não é causa: indica que as duas coisas andam juntas, não que uma provoca a outra.',
  };
}

// ---------------------------------------------------------------------------
// 3. Simulação de cenários («e se…»)
// ---------------------------------------------------------------------------

const CENARIOS = Object.freeze({
  recuperar_negativas: 'Os alunos com até N negativas recuperam essas disciplinas até ao mínimo',
  subir_disciplina: 'A média de uma disciplina sobe X valores',
  subir_turma: 'A média de uma turma sobe X valores em todas as disciplinas',
  reduzir_negativas_pct: 'Uma percentagem dos alunos com negativas recupera todas as disciplinas',
});

/**
 * Indicadores do conjunto a partir das médias actuais por disciplina. A
 * situação de cada aluno usa a regra oficial do sistema (situacaoFinalAluno):
 * primário sem recurso; 7.ª–9.ª até 2 negativas (não LP + Mat.); 10.ª–13.ª até 3.
 * Aqui as disciplinas nucleares do curso não são conhecidas (contam como não nucleares).
 */
function indicadoresDe(alunosMedias) {
  const avaliados = alunosMedias.filter((a) => a.medias.length);
  if (!avaliados.length) return { alunos: 0 };
  const n = avaliados.length;
  const pcts = avaliados.map((a) => (mediaDe(a.medias.map((m) => m.valor)) / a.maximo) * 100);
  let semNeg = 0; let recurso = 0; let reprovado = 0; let comNeg = 0;
  for (const a of avaliados) {
    const situacoes = a.medias.map((m) => ({ nome: m.disciplina, disciplina_chave: false, situacao: m.valor < a.minimo ? 'reprovado' : 'aprovado' }));
    if (situacoes.some((x) => x.situacao === 'reprovado')) comNeg += 1;
    const r = rules.situacaoFinalAluno(situacoes, a.classe).resultado;
    if (r === 'aprovado') semNeg += 1;
    else if (r === 'recurso') recurso += 1;
    else reprovado += 1;
  }
  return {
    alunos: n,
    media_geral_pct: r1(mediaDe(pcts)),
    com_negativas_pct: r1((comNeg / n) * 100),
    sem_negativas: semNeg,
    recurso,
    sem_direito_recurso: reprovado,
    transitariam_pct: r1((semNeg / n) * 100),
  };
}

function mediasAlunos(students) {
  return students.map((st) => ({
    matricula_id: st.matricula_id,
    turma_id: st.turma_id,
    turma: st.turma,
    classe: st.classe,
    maximo: maximoDaClasse(st.classe),
    minimo: minimoDaClasse(st.classe),
    medias: (st.disciplinas || [])
      .map((d) => ({ disciplina: d.disciplina, disciplina_id: d.disciplina_id, valor: decision.mediaActual(d) }))
      .filter((m) => m.valor !== null),
  }));
}

/**
 * Simula um cenário e devolve os indicadores antes e depois.
 * @param {Array} students matriz académica
 * @param {{tipo, max_negativas?, disciplina?, turma_id?, valores?, percentagem?, classe?}} cenario
 */
function simularCenario(students, cenario = {}) {
  const tipo = cenario.tipo;
  if (!CENARIOS[tipo]) {
    const e = new Error(`Cenário desconhecido. Use: ${Object.keys(CENARIOS).join(', ')}.`);
    e.status = 400;
    throw e;
  }
  const base = mediasAlunos(students).filter((a) => cenario.classe == null || Number(a.classe) === Number(cenario.classe));
  const antes = indicadoresDe(base);
  const clone = base.map((a) => ({ ...a, medias: a.medias.map((m) => ({ ...m })) }));
  const valores = Math.max(0, Math.min(10, Number(cenario.valores) || 0));
  let afectados = 0;
  let descricao;

  if (tipo === 'recuperar_negativas') {
    const limite = Math.max(1, Math.min(5, Number.parseInt(cenario.max_negativas, 10) || 1));
    for (const a of clone) {
      const negs = a.medias.filter((m) => m.valor < a.minimo);
      if (negs.length && negs.length <= limite) {
        negs.forEach((m) => { m.valor = a.minimo; });
        afectados += 1;
      }
    }
    descricao = `Os alunos com ${limite === 1 ? '1 negativa' : `até ${limite} negativas`} recuperam essas disciplinas até ao mínimo.`;
  } else if (tipo === 'subir_disciplina') {
    const alvo = String(cenario.disciplina || '').trim().toLowerCase();
    if (!alvo || !valores) { const e = new Error('Indique a disciplina e quantos valores sobe.'); e.status = 400; throw e; }
    for (const a of clone) {
      let mexeu = false;
      for (const m of a.medias) {
        if (String(m.disciplina).toLowerCase() === alvo) { m.valor = Math.min(a.maximo, m.valor + valores * (a.maximo / 20)); mexeu = true; }
      }
      if (mexeu) afectados += 1;
    }
    descricao = `A média de ${cenario.disciplina} sobe ${valores} valor(es) (na escala de 0–20; metade na escala de 0–10).`;
  } else if (tipo === 'subir_turma') {
    const tid = Number(cenario.turma_id);
    if (!tid || !valores) { const e = new Error('Indique a turma e quantos valores sobe.'); e.status = 400; throw e; }
    let nome = null;
    for (const a of clone) {
      if (a.turma_id !== tid) continue;
      nome = a.turma;
      a.medias.forEach((m) => { m.valor = Math.min(a.maximo, m.valor + valores * (a.maximo / 20)); });
      afectados += 1;
    }
    descricao = `A turma ${nome || `#${tid}`} sobe ${valores} valor(es) em todas as disciplinas.`;
  } else {
    const p = Math.max(0, Math.min(100, Number(cenario.percentagem) || 0));
    const comNeg = clone.filter((a) => a.medias.some((m) => m.valor < a.minimo));
    // Recuperam primeiro os mais próximos do mínimo (os que menos falta fazem).
    comNeg.sort((x, y) => soma(x.medias.filter((m) => m.valor < x.minimo).map((m) => x.minimo - m.valor)) / x.maximo
      - soma(y.medias.filter((m) => m.valor < y.minimo).map((m) => y.minimo - m.valor)) / y.maximo);
    const quantos = Math.round((comNeg.length * p) / 100);
    comNeg.slice(0, quantos).forEach((a) => { a.medias.forEach((m) => { if (m.valor < a.minimo) m.valor = a.minimo; }); afectados += 1; });
    descricao = `${p}% dos alunos com negativas (${quantos} aluno(s), os mais próximos do mínimo) recuperam todas as disciplinas.`;
  }

  const depois = indicadoresDe(clone);
  const delta = (k) => (antes[k] == null || depois[k] == null ? null : r1(depois[k] - antes[k]));
  return {
    cenario: { ...cenario, tipo, descricao },
    alunos_afectados: afectados,
    antes,
    depois,
    variacao: {
      media_geral_pp: delta('media_geral_pct'),
      com_negativas_pp: delta('com_negativas_pct'),
      transitariam_pp: delta('transitariam_pct'),
      sem_direito_recurso: depois.sem_direito_recurso - antes.sem_direito_recurso,
    },
    nota: 'Simulação sobre as médias actuais (o ano ainda não terminou), com a regra de recurso do sistema. «Transitariam» = sem negativas.',
  };
}

// ---------------------------------------------------------------------------
// 4. Impacto das decisões (antes/depois com grupo de referência)
// ---------------------------------------------------------------------------

/**
 * @param {Array<{matricula_id, grupo, media_pct, negativas}>} fotografia  estado no momento da decisão
 * @param {Map<number, {media_pct, negativas}>} actual                    estado agora
 */
function impactoDecisao(fotografia, actual) {
  const medir = (grupo) => {
    const linhas = fotografia.filter((f) => f.grupo === grupo)
      .map((f) => ({ antes: f, agora: actual.get(Number(f.matricula_id)) }))
      .filter((x) => x.agora);
    if (!linhas.length) return null;
    const mAntes = mediaDe(linhas.map((x) => Number(x.antes.media_pct)));
    const mAgora = mediaDe(linhas.map((x) => Number(x.agora.media_pct)));
    const negAntes = linhas.filter((x) => Number(x.antes.negativas) > 0).length;
    const negAgora = linhas.filter((x) => Number(x.agora.negativas) > 0).length;
    return {
      alunos: linhas.length,
      media_antes_pct: r1(mAntes),
      media_agora_pct: r1(mAgora),
      variacao_pp: r1(mAgora - mAntes),
      com_negativas_antes: negAntes,
      com_negativas_agora: negAgora,
      recuperaram: linhas.filter((x) => Number(x.antes.negativas) > 0 && Number(x.agora.negativas) === 0).length,
      negativas_media_antes: r1(mediaDe(linhas.map((x) => Number(x.antes.negativas)))),
      negativas_media_agora: r1(mediaDe(linhas.map((x) => Number(x.agora.negativas)))),
    };
  };
  const tratados = medir('tratado');
  const referencia = medir('referencia');
  const efeito = tratados && referencia ? r1(tratados.variacao_pp - referencia.variacao_pp) : null;
  let leitura = 'sem dados suficientes';
  if (tratados) {
    if (efeito === null) leitura = tratados.variacao_pp > 0 ? 'os alunos abrangidos melhoraram' : 'os alunos abrangidos não melhoraram';
    else if (efeito >= 2) leitura = 'os alunos abrangidos melhoraram mais do que os restantes';
    else if (efeito <= -2) leitura = 'os alunos abrangidos evoluíram pior do que os restantes';
    else leitura = 'evolução semelhante à dos restantes alunos';
  }
  return { tratados, referencia, efeito_estimado_pp: efeito, leitura };
}

/** Fotografia no momento da decisão: abrangidos e referência. */
function fotografar(students, turmaIds = []) {
  const alvo = new Set(turmaIds.map(Number));
  return students.map(situacaoActual).filter(Boolean).map((a) => ({
    matricula_id: a.matricula_id,
    grupo: alvo.has(Number(a.turma_id)) && a.negativas > 0 ? 'tratado' : 'referencia',
    media_pct: r2(a.media_pct),
    negativas: a.negativas,
  }));
}

// ---------------------------------------------------------------------------
// 5. Modelo preditivo experimental (regressão logística)
// ---------------------------------------------------------------------------

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/** Regressão logística por descida do gradiente, com regularização L2 e variáveis padronizadas. */
function treinarLogistica(X, y, { iteracoes = 2000, taxa = 0.1, l2 = 0.01 } = {}) {
  const n = X.length;
  const k = X[0] ? X[0].length : 0;
  const medias = Array.from({ length: k }, (_, j) => mediaDe(X.map((r) => r[j])));
  const dps = Array.from({ length: k }, (_, j) => {
    const m = medias[j];
    const v = n > 1 ? soma(X.map((r) => (r[j] - m) ** 2)) / (n - 1) : 0;
    return Math.sqrt(v) || 1;
  });
  const Z = X.map((r) => r.map((v, j) => (v - medias[j]) / dps[j]));
  let w = new Array(k).fill(0);
  let b = 0;
  for (let it = 0; it < iteracoes; it += 1) {
    const gw = new Array(k).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i += 1) {
      const p = sigmoid(b + Z[i].reduce((s, v, j) => s + v * w[j], 0));
      const erro = p - y[i];
      gb += erro;
      for (let j = 0; j < k; j += 1) gw[j] += erro * Z[i][j];
    }
    b -= (taxa * gb) / n;
    w = w.map((wj, j) => wj - taxa * (gw[j] / n + l2 * wj));
  }
  return {
    pesos: w,
    intercepto: b,
    medias,
    desvios: dps,
    prever(x) { return sigmoid(b + x.reduce((s, v, j) => s + ((v - medias[j]) / dps[j]) * w[j], 0)); },
  };
}

/** Área sob a curva ROC (probabilidade de ordenar bem um positivo e um negativo). */
function auc(probs, y) {
  const pos = probs.filter((_, i) => y[i] === 1);
  const neg = probs.filter((_, i) => y[i] === 0);
  if (!pos.length || !neg.length) return null;
  let s = 0;
  for (const p of pos) for (const q of neg) s += p > q ? 1 : p === q ? 0.5 : 0;
  return s / (pos.length * neg.length);
}

function metricasClassificacao(previsto, y, probs = null) {
  let vp = 0; let fp = 0; let vn = 0; let fn = 0;
  previsto.forEach((p, i) => {
    if (p === 1 && y[i] === 1) vp += 1;
    else if (p === 1) fp += 1;
    else if (y[i] === 1) fn += 1;
    else vn += 1;
  });
  const n = y.length;
  const precisao = vp + fp ? vp / (vp + fp) : null;
  const sensibilidade = vp + fn ? vp / (vp + fn) : null;
  return {
    n,
    exactidao: n ? r3((vp + vn) / n) : null,
    precisao: r3(precisao),
    sensibilidade: r3(sensibilidade),
    f1: precisao && sensibilidade ? r3((2 * precisao * sensibilidade) / (precisao + sensibilidade)) : null,
    auc: probs ? r3(auc(probs, y)) : null,
    matriz: { verdadeiros_positivos: vp, falsos_positivos: fp, verdadeiros_negativos: vn, falsos_negativos: fn },
  };
}

/** Validação cruzada k-fold (determinística: dobras por posição). */
function validacaoCruzada(X, y, k = 5, opcoes = {}) {
  const n = X.length;
  const dobras = Math.max(2, Math.min(k, n));
  const probs = new Array(n).fill(null);
  for (let f = 0; f < dobras; f += 1) {
    const teste = [];
    const treinoX = [];
    const treinoY = [];
    for (let i = 0; i < n; i += 1) {
      if (i % dobras === f) teste.push(i);
      else { treinoX.push(X[i]); treinoY.push(y[i]); }
    }
    if (!treinoY.includes(1) || !treinoY.includes(0)) {
      const taxaBase = mediaDe(treinoY) ?? 0;
      teste.forEach((i) => { probs[i] = taxaBase; });
      continue;
    }
    const modelo = treinarLogistica(treinoX, treinoY, opcoes);
    teste.forEach((i) => { probs[i] = modelo.prever(X[i]); });
  }
  return { probs, metricas: metricasClassificacao(probs.map((p) => (p >= 0.5 ? 1 : 0)), y, probs) };
}

const VARIAVEIS = Object.freeze([
  { id: 'media_pct', label: 'Média no trimestre anterior (% da escala)' },
  { id: 'negativas', label: 'Negativas no trimestre anterior' },
  { id: 'perto_minimo', label: 'Disciplinas perto do mínimo' },
  { id: 'queda_pp', label: 'Descida da média entre os dois trimestres anteriores (pp)' },
]);
/** Só entra quando há calendário escolar: faltas injustificadas no trimestre anterior. */
const VARIAVEL_FALTAS = Object.freeze({ id: 'faltas', label: 'Faltas injustificadas no trimestre anterior' });

/**
 * Faltas injustificadas por aluno e trimestre, com as datas do calendário escolar.
 * Faltas em férias (fora dos três trimestres) não contam.
 * @param {Array<{matricula_id, data_falta, injustificada}>} faltasRows
 * @param {Array<{trimestre, data_inicio, data_fim}>} calendario
 * @returns {Map<number, {1:number,2:number,3:number}>|null}  null sem calendário completo
 */
function faltasPorTrimestre(faltasRows = [], calendario = []) {
  if (!Array.isArray(calendario) || calendario.length !== 3) return null;
  const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));
  const cal = calendario.map((c) => ({ t: Number(c.trimestre), ini: iso(c.data_inicio), fim: iso(c.data_fim) }));
  const mapa = new Map();
  for (const r of faltasRows) {
    if (!Number(r.injustificada)) continue;
    const d = iso(r.data_falta);
    const c = cal.find((x) => x.ini <= d && d <= x.fim);
    if (!c) continue;
    const id = Number(r.matricula_id);
    if (!mapa.has(id)) mapa.set(id, { 1: 0, 2: 0, 3: 0 });
    mapa.get(id)[c.t] += 1;
  }
  return mapa;
}

/** Variáveis de um aluno usando só os trimestres anteriores ao alvo. */
function variaveisAluno(st, ate, faltas = null) {
  const max = maximoDaClasse(st.classe);
  const min = minimoDaClasse(st.classe);
  const trimestre = (t) => (st.disciplinas || []).map((d) => decision.mediaTrimestralCompleta(d, t)).filter((v) => v !== null);
  const ultimo = trimestre(ate);
  if (!ultimo.length) return null;
  const anterior = ate > 1 ? trimestre(ate - 1) : [];
  const pct = (vs) => (mediaDe(vs) / max) * 100;
  const x = [
    pct(ultimo),
    ultimo.filter((v) => v < min).length,
    ultimo.filter((v) => v >= min && v < min + max * 0.1).length,
    anterior.length ? Math.max(0, pct(anterior) - pct(ultimo)) : 0,
  ];
  if (faltas) x.push(((faltas.get(Number(st.matricula_id)) || {})[ate]) || 0);
  return x;
}

/** Trimestre mais recente com notas completas para a maioria dos alunos. */
function ultimoTrimestreFechado(students) {
  for (const t of [3, 2, 1]) {
    const comNotas = students.filter((st) => (st.disciplinas || []).some((d) => decision.mediaTrimestralCompleta(d, t) !== null)).length;
    if (students.length && comNotas / students.length >= 0.5) return t;
  }
  return null;
}

/**
 * Treina e avalia o modelo: variáveis do trimestre T-1 (e T-2) para prever
 * «pelo menos uma negativa» no trimestre T (o último fechado). Depois aplica-o
 * às notas do trimestre T para estimar o risco no trimestre seguinte.
 */
function modeloPreditivo(students, opcoes = {}) {
  const faltas = opcoes.faltasPorTrimestre || null;
  const variaveis = faltas ? [...VARIAVEIS, VARIAVEL_FALTAS] : VARIAVEIS;
  const alvoT = ultimoTrimestreFechado(students);
  if (!alvoT || alvoT < 2) {
    return { disponivel: false, motivo: 'É preciso pelo menos dois trimestres fechados para treinar e testar o modelo.' };
  }
  const X = [];
  const y = [];
  const persistencia = [];
  for (const st of students) {
    const x = variaveisAluno(st, alvoT - 1, faltas);
    const min = minimoDaClasse(st.classe);
    const alvo = (st.disciplinas || []).map((d) => decision.mediaTrimestralCompleta(d, alvoT)).filter((v) => v !== null);
    if (!x || !alvo.length) continue;
    X.push(x);
    y.push(alvo.some((v) => v < min) ? 1 : 0);
    persistencia.push(x[1] > 0 ? 1 : 0);
  }
  const positivos = y.filter((v) => v === 1).length;
  if (X.length < 20 || positivos < 3 || positivos > X.length - 3) {
    return { disponivel: false, motivo: `Dados insuficientes para treinar (${X.length} alunos, ${positivos} com negativas no ${alvoT}.º trimestre).`, alunos: X.length };
  }
  const cv = validacaoCruzada(X, y, 5);
  const regra = metricasClassificacao(persistencia, y);
  const modelo = treinarLogistica(X, y);
  const coeficientes = variaveis.map((v, j) => ({
    variavel: v.label,
    peso: r3(modelo.pesos[j]),
    // Odds ratio por um desvio padrão: >1 aumenta a probabilidade de negativa.
    odds_ratio_por_dp: r2(Math.exp(modelo.pesos[j])),
  }));

  // Previsão para o próximo trimestre com as notas do último fechado.
  const previsoes = [];
  if (alvoT < 3) {
    for (const st of students) {
      const x = variaveisAluno(st, alvoT, faltas);
      if (!x) continue;
      previsoes.push({ matricula_id: st.matricula_id, aluno: st.aluno, turma: st.turma, classe: st.classe, probabilidade_pct: r1(modelo.prever(x) * 100) });
    }
    previsoes.sort((a, b) => b.probabilidade_pct - a.probabilidade_pct);
  }
  return {
    disponivel: true,
    experimental: true,
    alvo: `pelo menos uma negativa no ${alvoT}.º trimestre`,
    treino: `variáveis do ${alvoT - 1}.º trimestre${alvoT > 2 ? ` e do ${alvoT - 2}.º` : ''}`,
    usa_faltas: !!faltas,
    alunos: X.length,
    taxa_base_pct: r1((positivos / X.length) * 100),
    validacao: { metodo: 'validação cruzada em 5 dobras', ...cv.metricas },
    regra_simples: { descricao: 'quem teve negativa no trimestre anterior volta a ter', ...regra },
    melhora_sobre_regra: cv.metricas.f1 !== null && regra.f1 !== null ? r3(cv.metricas.f1 - regra.f1) : null,
    coeficientes,
    previsao_proximo_trimestre: alvoT < 3 ? { trimestre: alvoT + 1, alunos: previsoes } : null,
    limitacoes: [
      'Treinado com um só ano lectivo: os resultados podem não se repetir noutro ano.',
      'Poucos alunos para treino; as métricas têm margem de erro grande.',
      faltas
        ? 'As faltas são atribuídas a cada trimestre pelas datas do calendário escolar; faltas em férias não contam.'
        : 'As faltas não entram porque o calendário escolar deste ano não está definido: sem as datas dos trimestres não se separam as faltas sem misturar o futuro com o passado.',
      'Serve para priorizar a atenção, não para decidir sobre um aluno.',
    ],
  };
}

module.exports = {
  FAIXAS,
  CENARIOS,
  VARIAVEIS,
  VARIAVEL_FALTAS,
  faltasPorTrimestre,
  quantil,
  resumoEstatistico,
  distribuicao,
  situacaoActual,
  estatisticaDescritiva,
  pearson,
  forcaCorrelacao,
  diagnostico,
  indicadoresDe,
  simularCenario,
  impactoDecisao,
  fotografar,
  treinarLogistica,
  auc,
  metricasClassificacao,
  validacaoCruzada,
  variaveisAluno,
  ultimoTrimestreFechado,
  modeloPreditivo,
};

/**
 * BI — Fase 5: respostas em linguagem natural, sem IA.
 *
 * Transforma o resultado de uma métrica numa resposta como a de uma pessoa:
 * primeiro a resposta directa, depois o que mais importa, o critério e o
 * período, e uma sugestão do passo seguinte. Também prepara a versão falada
 * (curta, sem símbolos) para a voz. Os números vêm sempre da métrica.
 */

const fmt = (v) => {
  if (typeof v === 'number') return v.toLocaleString('pt-PT', { maximumFractionDigits: 1 });
  return v == null ? '—' : String(v);
};
const rowsOf = (p) => (p.table && Array.isArray(p.table.rows) && p.table.rows.length ? p.table.rows : (p.rows || []));
const card = (p, label) => ((p.cards || []).find((c) => c.label === label) || {}).value;
const cardStart = (p, inicio) => ((p.cards || []).find((c) => c.label.startsWith(inicio)) || {}).value;
const lower = (t) => (t ? t.charAt(0).toLowerCase() + t.slice(1) : t);
const plural = (n, um, varios) => `${fmt(n)} ${Number(n) === 1 ? um : varios}`;
const lista = (itens) => (itens.length <= 1 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`);
const escopo = (p) => {
  const periodo = p.metric && p.metric.period;
  if (!periodo) return '';
  const partes = periodo.split(' · ').filter((x) => /classe|turma|\.ª [A-Z]|curso|INF|CEJ/.test(x) && !/trimestre/.test(x));
  return partes.length ? ` (${partes.join(', ')})` : '';
};

/** Resposta directa por métrica (1–2 frases). */
const LEADS = {
  painel_direccao(p) {
    const neg = cardStart(p, 'Alunos com negativas');
    const negCard = (p.cards || []).find((c) => c.key === 'negativas_pct');
    const risco = card(p, 'Alunos em risco alto (%)');
    const lanc = card(p, 'Notas lançadas (%)');
    const meta = negCard && negCard.meta ? ` (${negCard.meta})` : '';
    const tendencia = negCard && typeof negCard.variacao === 'number'
      ? (negCard.variacao < 0 ? ' A situação está a melhorar face ao trimestre anterior.' : negCard.variacao > 0 ? ' A situação piorou face ao trimestre anterior.' : '')
      : '';
    return `Neste momento, **${fmt(neg)} %** dos alunos têm pelo menos uma negativa na média actual${meta}, **${fmt(risco)} %** estão em risco alto e as notas estão **${fmt(lanc)} %** lançadas.${tendencia}`;
  },
  lancamento_notas(p) {
    const emFalta = card(p, 'Notas em falta');
    if (!emFalta) return 'Está tudo em dia: não há notas por lançar nos períodos que as turmas já ultrapassaram.';
    const porProf = new Map();
    for (const r of rowsOf(p)) if (r.em_falta > 0) porProf.set(r.professor, [...(porProf.get(r.professor) || []), `${r.disciplina} da ${r.turma}`]);
    const nomes = [...porProf.entries()].map(([prof, onde]) => `**${prof}** (${lista(onde)})`);
    return `Faltam lançar **${plural(emFalta, 'nota', 'notas')}**. ${porProf.size === 1 ? 'São todas de' : 'Os professores com notas em falta são'} ${lista(nomes)}.`;
  },
  indice_risco(p) {
    const altos = rowsOf(p).filter((r) => r.nivel === 'alto');
    if (!altos.length) return 'Boa notícia: nenhum aluno está em risco alto neste momento.';
    return `Há **${plural(altos.length, 'aluno', 'alunos')} em risco alto**${escopo(p)}. Os casos mais urgentes são ${lista(altos.slice(0, 3).map((r) => `**${r.aluno}** (${r.turma}, índice ${r.indice})`))}.`;
  },
  ranking_alunos(p) {
    const rows = (p.table && p.table.rows) || [];
    if (!rows.length) return null;
    const titulo = lower((p.insightData && p.insightData.titulo) || 'alunos');
    const modoNeg = /negativas/.test(titulo);
    return `Os ${titulo}${escopo(p)} são: ${lista(rows.slice(0, 5).map((r) => `**${r.aluno}** (${r.turma}, ${modoNeg ? `${r.negativas} negativa(s)` : r.media})`))}.`;
  },
  ranking_turmas(p) {
    const r = rowsOf(p)[0];
    if (!r) return null;
    const rotulo = lower(p.cards[0].label);
    return `A ${rotulo}${escopo(p)} é a **${r.turma}**: média de ${fmt(r.media_pct)} % da escala, ${fmt(r.sem_negativas_pct)} % dos alunos sem negativas e ${plural(r.com_negativas, 'aluno', 'alunos')} com negativas.`;
  },
  turmas_e_disciplinas(p) {
    const r = rowsOf(p)[0];
    if (!r) return null;
    return `A turma com pior desempenho${escopo(p)} é a **${r.turma}** (média de ${fmt(r.media_pct)} % da escala). As disciplinas que mais pesam são ${r.disciplinas}.`;
  },
  professores_pendentes_e_turmas(p) {
    const casos = rowsOf(p).filter((r) => r.atencao === 'sim');
    if (!casos.length) return 'Não encontrei professores que tenham, ao mesmo tempo, notas por lançar e turmas abaixo da média.';
    return `Sim: ${lista(casos.map((c) => `**${c.professor}** tem ${plural(c.notas_em_falta, 'nota', 'notas')} por lançar e lecciona em turmas abaixo da média (${c.turmas_abaixo_da_media})`))}.`;
  },
  diagnostico_escola(p) {
    const rows = rowsOf(p);
    if (!rows.length) return 'Não encontrei problemas relevantes com os dados actuais.';
    const altas = rows.filter((r) => r.prioridade === 'alta');
    return `Encontrei **${plural(rows.length, 'problema', 'problemas')}**, ${plural(altas.length, 'de prioridade alta', 'de prioridade alta')}. Os mais importantes: ${lista(rows.slice(0, 3).map((r) => `${lower(r.problema)} (${r.evidencia})`))}.`;
  },
  evolucao_alunos(p) {
    const d = p.insightData || {};
    return `Do ${d.de}.º para o ${d.para}.º trimestre${escopo(p)}, **${fmt(cardStart(p, 'Melhoraram'))}** aluno(s) melhoraram e **${fmt(cardStart(p, 'Pioraram'))}** pioraram; ${fmt(cardStart(p, 'Taxa de recuperação'))} % das negativas foram recuperadas.`;
  },
  evolucao_trimestral(p) {
    const v = p.insightData && p.insightData.variacaoGlobal;
    if (!v) return 'Ainda só há um trimestre fechado, por isso não consigo medir a evolução.';
    return `Do ${v.de}.º para o ${v.para}.º trimestre, a percentagem de alunos com negativas ${v.valor > 0 ? 'subiu' : v.valor < 0 ? 'desceu' : 'manteve-se'}${v.valor ? ` **${fmt(Math.abs(v.valor))} pontos percentuais**` : ''} (comparando os mesmos ${v.alunos} alunos).`;
  },
  faltas_e_resultados(p) {
    const rows = rowsOf(p);
    const zero = rows.find((r) => r.grupo === '0');
    const muitas = rows[rows.length - 1];
    if (!zero || !muitas || muitas === zero) return null;
    return `Os alunos com ${muitas.grupo} faltas injustificadas têm negativas em **${fmt(muitas.com_negativas_pct)} %** dos casos, contra **${fmt(zero.com_negativas_pct)} %** dos que não faltam. É uma associação: não prova que as faltas causem as negativas.`;
  },
  qualidade_dados(p) {
    const problemas = rowsOf(p).filter((r) => (r.registos || 0) > 0);
    if (!problemas.length) return 'Os dados estão consistentes: nenhuma das verificações encontrou problemas.';
    return `${plural(problemas.length, 'verificação encontrou', 'verificações encontraram')} problemas. Os principais: ${lista(problemas.slice(0, 3).map((r) => `${lower(r.verificacao)} (${r.registos})`))}.`;
  },
  media_por_disciplina(p) {
    const pior = card(p, 'Disciplina com média mais baixa');
    if (!pior) return null;
    return `A disciplina com média mais baixa${escopo(p)} é **${pior}**, com ${fmt(card(p, 'Média dessa disciplina (% da escala)'))} % da escala. A melhor é ${card(p, 'Disciplina com média mais alta')}.`;
  },
  evolucao_aluno(p) {
    return `${p.metric.period.split(' · ')[0]} tem média geral de **${fmt(card(p, 'Média geral'))}** e ${plural(card(p, 'Disciplinas negativas'), 'disciplina negativa', 'disciplinas negativas')}.`;
  },
  professores_resumo(p) {
    const rows = rowsOf(p);
    if (!rows.length) return null;
    const total = card(p, 'Professores activos');
    const sem = card(p, 'Sem turmas atribuídas');
    const carga = [...rows].sort((a, b) => b.tempos_semana - a.tempos_semana)[0];
    const neg = [...rows].filter((r) => r.negativos_pct != null).sort((a, b) => b.negativos_pct - a.negativos_pct)[0];
    const falta = rows.filter((r) => r.notas_em_falta > 0);
    return `Temos **${fmt(total)}** professores activos${sem ? ` (${sem} sem turmas)` : ', todos com turmas atribuídas'}. Quem tem mais carga é **${carga.professor}** (${carga.tempos_semana} tempos por semana em ${carga.turmas} turma(s))` +
      (neg ? `; a maior percentagem de resultados negativos é nas turmas de **${neg.professor}** (${fmt(neg.negativos_pct)} %)` : '') +
      (falta.length ? `; ${lista(falta.map((r) => `**${r.professor}**`))} ainda ${falta.length === 1 ? 'tem' : 'têm'} notas por lançar.` : '; não há notas por lançar.');
  },
  resultados_finais(p) {
    const t = (p.extra && p.extra.totais) || {};
    if (!t.alunos) return null;
    const v = (n, um, varios) => `${fmt(n)} ${Number(n) === 1 ? um : varios}`;
    const base = `Dos **${plural(t.alunos, 'aluno', 'alunos')}**${escopo(p)}, **${v(t.transita, 'transita', 'transitam')}**, ${v(t.recurso, 'está em recurso', 'estão em recurso')} e ${v(t.nao_transita, 'não transita', 'não transitam')}`;
    const inc = t.incompleto ? `; ${plural(t.incompleto, 'aluno ainda não tem', 'alunos ainda não têm')} resultado porque há notas por lançar (não contam como reprovados)` : '';
    const taxa = t.taxa_transicao != null ? ` A taxa de transição dos que já têm resultado é **${fmt(t.taxa_transicao)} %**.` : '';
    return `${base}${inc}.${taxa}`;
  },
  movimento_matriculas(p) {
    const total = card(p, 'Matrículas no ano');
    const anul = card(p, 'Anuladas (abandono)');
    const transf = card(p, 'Transferidas');
    if (!total) return null;
    if (!anul && !transf) return `Das **${plural(total, 'matrícula', 'matrículas')}** do ano lectivo${escopo(p)}, nenhuma foi anulada nem transferida: **não há abandono registado**.`;
    return `Das **${plural(total, 'matrícula', 'matrículas')}** do ano lectivo${escopo(p)}, **${fmt(anul)}** foram anuladas (taxa de abandono de **${fmt(card(p, 'Taxa de abandono (%)'))} %**) e ${fmt(transf)} transferidas (${fmt(card(p, 'Taxa de transferência (%)'))} %).`;
  },
  comparacao_cursos(p) {
    const rows = rowsOf(p).filter((r) => r.media_pct != null);
    if (!rows.length) return null;
    const melhor = rows[0];
    const pior = rows[rows.length - 1];
    if (rows.length === 1) return `Só há resultados para **${melhor.curso}**: média de ${fmt(melhor.media_pct)} % da escala.`;
    return `O curso com melhor média é **${melhor.curso}** (${fmt(melhor.media_pct)} % da escala) e o mais baixo é **${pior.curso}** (${fmt(pior.media_pct)} %). ` +
      `Alunos com negativas: ${lista(rows.map((r) => `${r.curso} ${fmt(r.com_negativas_pct)} %`))}.`;
  },
  ocupacao_vagas(p) {
    const vagas = card(p, 'Vagas totais');
    if (!vagas) return null;
    const r = rowsOf(p)[0];
    return `Estão ocupadas **${fmt(card(p, 'Matrículas activas'))} de ${fmt(vagas)} vagas** (${fmt(card(p, 'Ocupação (%)'))} %).` +
      (r ? ` A série mais cheia é **${r.serie}** (${fmt(r.ocupacao_pct)} %, ${plural(r.livres, 'vaga livre', 'vagas livres')}).` : '');
  },
  alunos_negativa_disciplina(p) {
    const rows = rowsOf(p);
    const disc = (p.extra && p.extra.disciplina) || 'esta disciplina';
    if (!rows.length) return `Nenhum aluno tem negativa a **${disc}**${escopo(p)} na média actual.`;
    return `**${plural(rows.length, 'aluno tem', 'alunos têm')} negativa a ${disc}**${escopo(p)} na média actual: ` +
      `${lista(rows.slice(0, 8).map((r) => `**${r.aluno}** (${fmt(r.media)})`))}${rows.length > 8 ? ' e outros' : ''}.`;
  },
  perto_da_positiva(p) {
    const rows = rowsOf(p);
    if (!rows.length) return 'Não há alunos a menos de 10 % da escala da positiva.';
    return `Há **${plural(rows.length, 'caso', 'casos')}** de alunos muito perto da positiva${escopo(p)}. Os mais próximos: ${lista(rows.slice(0, 3).map((r) => `**${r.aluno}** em ${r.disciplina} (${r.media})`))}.`;
  },
};

/** Próxima pergunta sugerida (o "sim" seguinte executa-a). */
const SUGESTOES = {
  painel_direccao: ['quem precisa de apoio primeiro', 'quem precisa de apoio primeiro?'],
  alunos_negativa_disciplina: ['os alunos que estão perto da positiva', 'quais são os alunos perto da positiva?'],
  resultados_finais: ['os alunos que estão perto da positiva', 'quais são os alunos perto da positiva?'],
  movimento_matriculas: ['a ocupação das vagas', 'qual é a ocupação das vagas?'],
  comparacao_cursos: ['os resultados finais por curso', 'resultados finais por curso'],
  ocupacao_vagas: ['as inscrições por decidir', 'inscrições pendentes há mais tempo'],
  indice_risco: ['que turmas têm mais alunos com negativas', 'qual é a turma com mais negativas?'],
  ranking_turmas: ['que disciplinas pesam mais nas piores turmas', 'quais são as turmas com pior desempenho e que disciplinas contribuem?'],
  turmas_e_disciplinas: ['os alunos com mais negativas', 'quais são os alunos com mais negativas?'],
  lancamento_notas: ['se esses professores também têm turmas com baixo aproveitamento', 'existem professores com notas por lançar e turmas com baixo aproveitamento?'],
  diagnostico_escola: ['quem precisa de apoio primeiro', 'quem precisa de apoio primeiro?'],
  evolucao_trimestral: ['que alunos pioraram', 'que alunos pioraram entre trimestres?'],
  evolucao_alunos: ['os alunos com desempenho consistentemente baixo', 'alunos com desempenho consistentemente baixo'],
  ranking_alunos: ['os alunos que estão perto da positiva', 'quais são os alunos perto da positiva?'],
  qualidade_dados: ['a completude das avaliações por turma', 'qual é a completude das avaliações por turma?'],
  faltas_e_resultados: ['os alunos com mais faltas injustificadas', 'quais são os alunos com mais faltas injustificadas?'],
  media_por_disciplina: ['que turmas têm pior desempenho e porquê', 'quais são as turmas com pior desempenho e que disciplinas contribuem?'],
  perto_da_positiva: ['quem precisa de apoio primeiro', 'quem precisa de apoio primeiro?'],
  total_professores: ['o resumo dos professores (turmas, notas e resultados)', 'resumo dos professores'],
  total_alunos: ['o painel da direcção', 'mostra o painel da direcção'],
};

const TECNICO = /\b(SELECT|FROM|COUNT\(|WHERE|GROUP BY|JOIN)\b/;

function genericLead(p) {
  const nome = p.metric.name;
  const cs = (p.cards || []).slice(0, 3);
  if (!cs.length) return `Consultei «${nome}».`;
  if (cs.length === 1 && /^(total|alunos activos|matr|inscri|cursos|disciplinas registadas|turmas existentes)/i.test(nome)) {
    return typeof cs[0].value === 'number' && !/%/.test(cs[0].label)
      ? `Neste momento há **${fmt(cs[0].value)}** ${lower(cs[0].label)}${escopo(p)}.`
      : `${cs[0].label}${escopo(p)}: **${fmt(cs[0].value)}**.`;
  }
  return `${nome}${escopo(p)}: ${lista(cs.map((c) => `${lower(c.label)} **${fmt(c.value)}**`))}.`;
}

function registos(p) {
  const considerados = (p.cards || []).find((c) => /considerad|\bcompletos|avaliados|comparados/i.test(c.label) && typeof c.value === 'number');
  const excluidos = (p.cards || []).find((c) => /excluíd|incomplet/i.test(c.label) && typeof c.value === 'number');
  const partes = [];
  if (considerados) partes.push(`${lower(considerados.label)}: ${fmt(considerados.value)}`);
  if (excluidos && excluidos.value && excluidos !== considerados) partes.push(`${lower(excluidos.label)}: ${fmt(excluidos.value)}`);
  return partes.join('; ');
}

/**
 * Resposta completa: { reply (markdown), speech (texto curto para a voz),
 * suggestion (pergunta seguinte) }.
 */
function narrar(payload) {
  const p = payload;
  if (p.insufficientData) {
    const precisa = p.extra && p.extra.precisa;
    const reply = precisa || `Ainda não há dados suficientes para «${lower(p.metric.name)}»${escopo(p)}. Não interprete a falta de dados como aprovação ou reprovação.`;
    return { reply, speech: reply.replace(/[*_«»]/g, ''), suggestion: null };
  }
  const leadFn = LEADS[p.metric.id];
  const lead = (leadFn && leadFn(p)) || genericLead(p);
  const linhas = [lead];

  const pontos = (p.insights || []).filter((i) => ['finding', 'warning'].includes(i.type)).slice(0, 3);
  if (pontos.length) linhas.push('', ...pontos.map((i) => `- **${i.title}:** ${i.detail}`));
  const rec = (p.insights || []).find((i) => i.type === 'recommendation');
  if (rec) linhas.push('', `**O que sugiro:** ${rec.detail}`);

  const reg = registos(p);
  const periodo = p.metric.period ? `Período: ${p.metric.period}.` : '';
  const criterio = p.metric.formula && !TECNICO.test(p.metric.formula) ? `Critério: ${p.metric.formula}.` : '';
  const rodape = [periodo, reg ? `Registos — ${reg}.` : '', criterio].filter(Boolean).join(' ');
  if (rodape) linhas.push('', `_${rodape}_`);

  const sug = SUGESTOES[p.metric.id] || null;
  const suggestion = sug ? sug[1] : null;
  if (sug) linhas.push('', `Quer que veja também ${sug[0]}?`);

  const speech = lead.replace(/\*\*/g, '').replace(/[_«»]/g, '').replace(/\s+/g, ' ').trim() +
    ((p.table && (p.table.rows || []).length > 3) || (p.chart && p.chart.data && p.chart.data.length > 3) ? ' Os detalhes estão no ecrã.' : '');
  return { reply: linhas.join('\n'), speech, suggestion };
}

/** "sim", "pode ser", "claro" — aceitar a sugestão anterior. */
const AFIRMATIVO = /^(sim|s|pode ser|claro|ok|okay|esta bem|tá bem|ta bem|quero|faz isso|faca isso|por favor|sim por favor|pode|vamos|bora|isso)[\s.!]*$/i;
function aceitaSugestao(message) {
  const t = String(message || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  return AFIRMATIVO.test(t);
}

module.exports = { narrar, aceitaSugestao, SUGESTOES, LEADS };

const analyticsDb = require('../../config/analyticsDatabase');
const aiMetrics = require('./ai.metrics');
const aiService = require('./ai.service');
const aiAutonomy = require('./ai.autonomy');
const aiInsights = require('./ai.insights');
const narrative = require('./ai.bi.narrative');
const aiEngine = require('./ai.engine');
const aiMemory = require('./ai.memory');
const { toAngolanPortuguese } = require('./ai.language');


// Significado exacto de cada cartão, para a IA não tirar conclusões que os
// dados não permitem (ex.: "conta activa" não quer dizer "vai às aulas").
const CARD_MEANINGS = Object.freeze({
  'Alunos registados': 'Alunos registados: alunos com ficha no sistema, matriculados ou não.',
  'Alunos activos': 'Alunos activos: alunos com matrícula activa numa turma activa, ou seja, os que frequentam o ano lectivo.',
  'Professores': 'Professores: contas com o perfil de professor.',
  'Cursos activos': 'Cursos activos: cursos marcados como activos no catálogo; não quer dizer que tenham alunos.',
  'Turmas activas': 'Turmas activas: turmas marcadas como activas; não diz quantos alunos têm.',
  'Disciplinas activas': 'Disciplinas activas: disciplinas do catálogo marcadas como activas.',
  'Matrículas activas': 'Matrículas activas: número de alunos com matrícula activa numa turma. Só estes estão matriculados.',
  'Inscrições': 'Inscrições: pedidos de inscrição recebidos (candidaturas), em qualquer estado.',
  'Resultados trimestrais completos': 'Resultados trimestrais completos: combinações aluno + disciplina + trimestre com todas as provas lançadas.',
  'Resultados incompletos': 'Resultados incompletos: combinações aluno + disciplina + trimestre a que falta pelo menos uma prova. Incompleto não é reprovado.',
  'Notas lançadas (%)': 'Notas lançadas: percentagem das provas que já deviam estar lançadas (até ao período mais avançado de cada turma). O período em curso não conta como falta.',
  'Professores com notas em falta': 'Professores com notas em falta: professores com pelo menos uma prova por lançar num período que a turma já ultrapassou.',
  'Aprovação nos trimestres fechados (%)': 'Taxa oficial: resultados por disciplina e trimestre com as duas provas lançadas que ficaram positivos; os incompletos não entram na conta.',
  'Alunos com negativas na média actual (%)': 'Alunos com negativas na média actual: sinal precoce que usa as provas já lançadas, mesmo com o trimestre a meio; alunos com pelo menos uma disciplina com média actual abaixo do mínimo (5 até à 6.ª, 10 a partir da 7.ª). Não quer dizer reprovação no fim do ano.',
  'Faltas por aluno (média)': 'Faltas por aluno: total de faltas registadas a dividir pelos alunos com matrícula activa.',
  'Inscrições por decidir': 'Inscrições por decidir: pedidos pendentes ou em análise.',
});

function formatMetricContext(payload) {
  const lines = [
    `Indicador: ${payload.metric.name}`,
    `Descrição: ${payload.metric.description}`,
    `Fórmula: ${payload.metric.formula}`,
    `Fonte: ${payload.metric.source}`,
    `Período: ${payload.metric.period}`,
    `Gerado em: ${payload.generatedAt}`,
  ];

  if (payload.insufficientData) {
    lines.push('Dados insuficientes para este indicador.');
  }

  const glossary = (payload.cards || [])
    .map((card) => CARD_MEANINGS[card.label])
    .filter(Boolean);
  if (glossary.length) {
    lines.push('O QUE CADA VALOR QUER DIZER (não acrescentes outros significados):');
    lines.push(...glossary.map((text) => `- ${text}`));
  }

  if (payload.cards?.length) {
    lines.push('Cartões:');
    const ESTADOS = { verde: 'dentro da meta', amarelo: 'perto da meta (fora do objectivo, mas dentro da margem)', vermelho: 'fora da meta' };
    for (const card of payload.cards) {
      const estado = card.estado ? ` [${ESTADOS[card.estado] || card.estado}${card.meta ? `; ${card.meta}` : ''}]` : '';
      lines.push(`- ${card.label}: ${card.value}${estado}`);
    }
    const comMeta = payload.cards.filter((c) => c.estado);
    if (comMeta.length) {
      const grupo = (e) => comMeta.filter((c) => c.estado === e).map((c) => c.label).join('; ') || 'nenhum';
      lines.push(`SEMÁFOROS (usa exactamente esta classificação): fora da meta (vermelho): ${grupo('vermelho')}. Perto da meta (amarelo — NÃO está dentro da meta): ${grupo('amarelo')}. Dentro da meta (verde): ${grupo('verde')}. Os restantes cartões não têm meta.`);
    }
  }

  if (payload.insights?.length) {
    lines.push('LEITURAS AUTOMÁTICAS DERIVADAS DOS RESULTADOS:');
    for (const insight of payload.insights) {
      lines.push('- ' + insight.type + ': ' + insight.title + ' — ' + insight.detail);
    }
  }

  if (payload.table?.rows?.length) {
    lines.push('Tabela (amostra):');
    const sample = payload.table.rows.slice(0, 15);
    for (const row of sample) {
      lines.push(`- ${JSON.stringify(row)}`);
    }
  }

  return lines.join('\n');
}

function getSafeDatabaseErrorDetails(error) {
  if (!error) return null;

  const message = String(error.message || 'Erro sem mensagem')
    .replace(/(password|passwd|pwd)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[redacted]')
    .replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, '[certificate redacted]');

  return {
    name: error.name || undefined,
    code: error.code || undefined,
    errno: error.errno || undefined,
    sqlState: error.sqlState || undefined,
    fatal: typeof error.fatal === 'boolean' ? error.fatal : undefined,
    syscall: error.syscall || undefined,
    address: error.address || undefined,
    port: error.port || undefined,
    message,
  };
}

function buildDeterministicReply(payload) {
  if (payload.insufficientData) {
    return [
      `Consultei o indicador «${payload.metric.name}».`,
      'Não existem dados suficientes na base analítica para calcular este resultado neste momento.',
      `Definição: ${payload.metric.description}`,
      `Fonte: ${payload.metric.source}. Período: ${payload.metric.period}.`,
      `Consulta efectuada em ${payload.generatedAt}.`,
    ].join(' ');
  }

  const parts = [
    `Resultado do indicador «${payload.metric.name}».`,
    payload.metric.description,
  ];

  if (payload.cards?.length) {
    parts.push(
      'Valores: ' +
        payload.cards.map((card) => `${card.label} = ${card.value}`).join('; ') +
        '.'
    );
  }

  parts.push(
    `Fórmula: ${payload.metric.formula}. Fonte: ${payload.metric.source}. Período de referência: ${payload.metric.period}.`,
    payload.individualData
      ? `Dados obtidos em ${payload.generatedAt}. A tabela contém apenas identificação básica e resultados académicos necessários à análise.`
      : `Dados obtidos em ${payload.generatedAt}. Estes valores são agregados e não incluem identificação individual de alunos.`
  );

  if (payload.insights?.length) {
    parts.push('Leituras automáticas: ' + payload.insights.map((item) => item.title + ': ' + item.detail).join(' '));
  }

  return parts.join(' ');
}

// "O que isso significa?", "explica", "não percebi"… pedem a explicação do
// último indicador mostrado nesta conversa, não um indicador novo.
const EXPLAIN_REQUEST = /^(?:e\s+)?(?:(?:o\s*que|oq|q)\s+(?:e\s+que\s+)?(?:isso|isto|esse|este|estes|esses|aquilo|esses numeros|estes numeros)\s+(?:significa|significam|quer dizer|querem dizer)|(?:o\s*que|oq)\s+(?:significa|quer dizer)\s+(?:isso|isto)|explica(?:-me|r)?(?:\s+(?:isso|isto|melhor|o resultado|os numeros))?|explique(?:\s+(?:isso|isto|melhor))?|como assim|nao (?:percebi|entendi|compreendi)|interpreta(?:-me)?(?:\s+(?:isso|isto|os numeros))?|isso e (?:bom|mau|positivo|negativo|preocupante))\b/;

function isExplanationRequest(message) {
  const normalized = aiAutonomy.normalizeText
    ? aiAutonomy.normalizeText(message)
    : String(message || '').toLowerCase();
  return normalized.length <= 80 && EXPLAIN_REQUEST.test(normalized);
}

// Reconstrói o âmbito (classe, turma, trimestre) do último indicador.
function scopeFromState(base, state) {
  if (!state) return base;
  const parts = [base];
  if (state.classe) parts.push(`da ${state.classe}.ª classe`);
  if (state.turma) parts.push(`turma ${state.turma}`);
  if (state.trimestre) parts.push(`no ${state.trimestre}.º trimestre`);
  else if (state.periodo === 'anual') parts.push('anual');
  else if (state.periodo === 'ate_2') parts.push('até ao 2.º trimestre');
  return parts.join(' ');
}

function buildPlainExplanation(payload) {
  const lines = [`**${payload.metric.name}** — ${payload.metric.description}`];
  for (const insight of payload.insights || []) {
    lines.push(`- **${insight.title}:** ${insight.detail}`);
  }
  if (!(payload.insights || []).length && payload.cards?.length) {
    lines.push(...payload.cards.slice(0, 6).map((card) => `- ${card.label}: ${card.value}`));
  }
  return lines.join('\n');
}

function buildUnavailableReply() {
  return [
    'O Assistente BI precisa da ligação analítica de leitura (variáveis DB_ANALYTICS_* e conta colegio_bi) para devolver indicadores reais.',
    'Enquanto essa configuração estiver incompleta, não apresento números inventados.',
    'Posso explicar definições de indicadores: total de alunos registados, alunos activos, matrículas por estado, distribuição por curso/classe, taxa de notas positivas e médias por disciplina.',
  ].join(' ');
}

function buildUnmatchedReply(message) {
  return [
    `Não consegui ligar «${String(message || '').slice(0, 120)}» a um indicador. Experimente uma destas formas:`,
    '- **Visão geral:** «Mostra o painel da direcção», «Faz um diagnóstico geral da escola», «Que indicadores estão a vermelho?»',
    '- **Alunos:** «Quem são os 5 melhores alunos da 9.ª classe?», «Que alunos estão em risco?», «Alunos com negativa a Matemática na 9.ª A»',
    '- **Turmas e disciplinas:** «Qual é a turma com mais negativas?», «Em que disciplinas os alunos têm mais dificuldade?»',
    '- **Professores:** «Que professores têm notas por lançar?», «Qual é o professor com mais alunos negativos?»',
    '- **Resultado do ano:** «Quantos alunos transitam de classe?», «Resultado do ano da 7.ª A»',
    '- **Escola:** «Qual é a taxa de abandono?», «Compara os cursos», «Qual é a ocupação das vagas?», «Existe relação entre faltas e negativas?»',
    `Há ${aiMetrics.listMetrics().length} indicadores no total.`,
  ].join('\n');
}

const LANGUAGE_RULES = [
  'Quando dois indicadores aparecem relacionados (ex.: faltas e negativas), diz sempre que é uma associação e que não prova que um cause o outro.',
  'Sê exacto com proporções: 50 % é metade (não "mais de metade"); usa os números da tabela tal como estão.',
  'Usa os semáforos tal como vêm: um indicador «perto da meta» (amarelo) não está dentro da meta e deve ser referido; cartões sem meta não estão «dentro dos limites».',
  'Se houver alunos incompletos (notas por lançar), diz sempre quantos são e que não contam como reprovados; uma taxa calculada só sobre os já decididos tem de o dizer.',
  'Se a tabela ou as leituras trazem nomes (professores, turmas, disciplinas), usa-os quando forem pedidos; nunca digas que os nomes não estão disponíveis quando aparecem nos dados.',
  'Se o pedido não cabe no indicador mostrado, diz qual indicador responde (ex.: «Lançamento de notas por professor e turma») em vez de dizer que a informação não existe.',
  'Explica de forma clara o significado dos números para a direcção, que não é da área de informática.',
  'Linguagem simples: nunca uses nomes de campos, tabelas, código ou valores técnicos (ex.: "ativo = 1", "registos aluno-disciplina-trimestre", "snapshot", "query", "SQL"). Diz "conta activa", "resultados de cada aluno por disciplina e trimestre", "fotografia de hoje".',
  'Português de Angola correcto (norma europeia): activo, activa, actual, efectivo, reflectir, direcção, projecto. Nunca "ativo", "atual", "refletindo".',
  'Descreve só o que os números mostram. Não inventes causas nem consequências que os dados não provam; no máximo, sugere o que vale a pena verificar.',
  'Usa o significado de cada valor tal como vem em "O QUE CADA VALOR QUER DIZER".',
  'O âmbito (trimestre, classe) é o que vem no campo "Período" do indicador. Nunca digas que os números são de um trimestre ou classe que não esteja lá; se a pessoa pediu outro âmbito e ele não aparece, diz que este indicador não o separa.',
  'Se houver a leitura "Poucos dados", começa por esse aviso e não tires conclusões sobre o colégio a partir das percentagens.',
];

// ---------------------------------------------------------------------------
// Conversa livre: quando a mensagem não corresponde a um indicador, o BI
// conversa como os outros assistentes e calcula indicadores com uma
// ferramenta (sempre do catálogo fechado, nunca SQL).
// ---------------------------------------------------------------------------

const MAX_TOOL_RESULT_CHARS = 6000;

function indicatorCatalogue() {
  return aiMetrics.listMetrics().map((m) => `- ${m.id}: ${m.name} — ${m.description}`).join('\n');
}

function biToolDefinitions() {
  return [{
    type: 'function',
    name: 'calcular_indicador',
    description: 'Calcula um indicador do catálogo com os dados reais do colégio (só leitura, valores agregados). Usa-o sempre que precisares de números; nunca respondas números de memória.',
    parameters: {
      type: 'object',
      properties: {
        indicador: { type: 'string', enum: Object.keys(aiMetrics.METRICS) },
        ambito: {
          type: 'string',
          description: 'Opcional: classe, turma, curso ou período em palavras (ex.: "10.ª classe no 2.º trimestre").',
        },
      },
      required: ['indicador'],
      additionalProperties: false,
    },
  }];
}

function compactPayload(payload) {
  const result = {
    indicador: payload.metric.name,
    descricao: payload.metric.description,
    periodo: payload.metric.period,
    dados_insuficientes: payload.insufficientData || undefined,
    valores: (payload.cards || []).map((c) => ({ [c.label]: c.value })),
    significado: (payload.cards || []).map((c) => CARD_MEANINGS[c.label]).filter(Boolean),
    leituras: (payload.insights || []).map((i) => `${i.title}: ${i.detail}`),
    tabela: payload.table?.rows ? payload.table.rows.slice(0, 15) : undefined,
  };
  let text = JSON.stringify(result);
  if (text.length > MAX_TOOL_RESULT_CHARS) {
    result.tabela = result.tabela ? result.tabela.slice(0, 5) : undefined;
    result.nota = 'Tabela encurtada; o ecrã mostra a tabela completa.';
    text = JSON.stringify(result).slice(0, MAX_TOOL_RESULT_CHARS);
  }
  return text;
}

const DETAIL_REQUEST = /\b(nomes?|quem (e|sao)|quais (sao|e)|identifica\w*|lista\w*|relatorio|detalhe\w*|mostra\w* (os|quem)|diz\w*-?me quem)\b/;

function drillDownMetric(message, remembered, history = []) {
  const text = aiAutonomy.normalizeText(message);
  if (!DETAIL_REQUEST.test(text)) return null;
  if (aiMetrics.matchMetric(message)) return null; // a pergunta já nomeia um indicador
  const recent = (history || []).slice(-4).map((h) => aiAutonomy.normalizeText(h && h.content)).join(' ');
  const about = `${text} ${recent}`;
  const fromPanel = ['painel_direccao', 'total_professores', 'desempenho_por_professor'].includes(remembered.id);
  // Noutros indicadores, o detalhe é o próprio indicador (já traz os nomes).
  if (!fromPanel) return remembered;
  if (/\b(lanc|lancar|lancad|por lancar|dancar|notas em falta|provas em falta)/.test(about)) return aiMetrics.METRICS.lancamento_notas || null;
  if (remembered.id === 'painel_direccao' && /\b(assiduidade|faltas por aluno)\b/.test(about)) return aiMetrics.METRICS.assiduidade_por_turma || null;
  if (remembered.id === 'painel_direccao' && /\binscric/.test(about)) return aiMetrics.METRICS.evolucao_inscricoes || null;
  return null;
}

async function converse({ message, history, userId, context }) {
  const calculated = [];
  const instructions = [
    'És o Assistente de Business Intelligence do Colégio Mara e Lu e conversas com a direcção.',
    'Conversa de forma natural: responde a cumprimentos, agradecimentos, perguntas sobre o que sabes fazer, pedidos de comparação, de explicação ou de recomendação, sempre ligando a conversa aos indicadores do colégio.',
    'Para qualquer número, usa a ferramenta calcular_indicador (podes chamá-la mais de uma vez para comparar). Nunca inventes valores, tendências ou rankings.',
    'Se a pessoa pedir algo que nenhum indicador mede (ex.: propinas, presenças diárias, satisfação), diz isso com clareza e sugere o indicador mais próximo.',
    'Recomendações são sugestões para a direcção decidir; nunca digas que executaste uma acção.',
    'Se a pergunta for ambígua, faz uma pergunta curta de esclarecimento.',
    ...LANGUAGE_RULES,
    'Responde em no máximo cerca de 120 palavras, com Markdown simples (listas e **negrito**).',
    '',
    'INDICADORES DISPONÍVEIS (id: nome — descrição):',
    indicatorCatalogue(),
    ...(context && aiMemory.buildContextBlock(context)
      ? ['', 'MEMÓRIA DA CONVERSA E DO UTILIZADOR:', aiMemory.buildContextBlock(context)]
      : []),
  ].join('\n');

  const response = await aiEngine.respondWithTools({
    assistant: 'bi',
    userId,
    instructions,
    input: [...aiEngine.normalizeHistory(history), { role: 'user', content: message }],
    tools: biToolDefinitions(),
    execute: async (name, rawArgs) => {
      if (name !== 'calcular_indicador') {
        return JSON.stringify({ erro: 'ferramenta_desconhecida' });
      }
      let args = rawArgs;
      try {
        args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : (rawArgs || {});
      } catch (_) {
        return JSON.stringify({ erro: 'argumentos_invalidos' });
      }
      const metric = aiMetrics.METRICS[args.indicador];
      if (!metric) return JSON.stringify({ erro: 'indicador_desconhecido' });
      try {
        const scope = String(args.ambito || '').slice(0, 200);
        const payload = await aiMetrics.runMetric(metric.id, `${metric.name} ${scope}`.trim());
        payload.insights = aiInsights.buildInsights(payload);
        calculated.push(payload);
        return compactPayload(payload);
      } catch (error) {
        console.error('[AI bi] calcular_indicador falhou:', error.code || error.message);
        return JSON.stringify({ erro: 'indisponivel', mensagem: 'Não foi possível calcular este indicador agora.' });
      }
    },
  });

  const last = calculated[calculated.length - 1] || null;
  return {
    assistant: aiService.ASSISTANTS.bi,
    mode: 'openai',
    reply: aiService.isDegenerate(response.text)
      ? 'Desculpe, não consegui preparar uma resposta clara desta vez. Pode repetir a pergunta?'
      : toAngolanPortuguese(response.text),
    model: response.model,
    usage: response.usage,
    costUsd: response.costUsd,
    reservedUsd: response.reservedUsd,
    toolsUsed: response.toolsUsed,
    visuals: last
      ? {
        cards: last.cards,
        insights: last.insights,
        chart: last.chart,
        table: last.table,
        generatedAt: last.generatedAt,
        metric: last.metric,
      }
      : null,
    metric: last ? last.metric : null,
  };
}

// Sem IA: cumprimentos e agradecimentos têm resposta própria.
function buildSmallTalkReply(message) {
  const normalized = aiAutonomy.normalizeText(message);
  if (/obrigad|valeu/.test(normalized)) {
    return 'De nada! Se quiser, posso calcular outro indicador — por exemplo, o aproveitamento por turma ou a distribuição de faltas.';
  }
  if (/^(ok|okay|certo|entendi|percebi|fixe|beleza)/.test(normalized)) {
    return 'Combinado. Quando quiser, peça outro indicador ou diga «explica» para eu explicar o último resultado.';
  }
  return 'Olá! Posso calcular indicadores do colégio com os dados reais — por exemplo, o resumo executivo, o aproveitamento por turma ou as médias por disciplina. O que quer analisar?';
}

async function interpretWithOpenAI(message, history, payload, userId = null, context = null, explaining = false) {
  const instructions = [
    ...(explaining
      ? ['A pessoa pediu para explicar o resultado anterior deste indicador. Explica em palavras simples o que ele quer dizer para o colégio, sem repetir os números todos.']
      : []),
    'És o Assistente de Business Intelligence do Colégio Mara e Lu.',
    'Recebeste resultados analíticos já calculados no backend. Usa apenas esses valores.',
    'Não inventes métricas, percentagens, rankings ou tendências ausentes dos dados.',
    'As leituras automáticas fornecidas pelo backend são cálculos determinísticos derivados destes resultados. Podes explicá-las, mas não afirmes que uma recomendação foi executada.',
    ...LANGUAGE_RULES,
    'Se os dados forem insuficientes, declara-o explicitamente.',
    'NÃO faças uma lista com os valores dos cartões: o sistema já os mostra por cima da tua resposta. Começa por uma frase com o resultado principal e depois escreve 2 ou 3 frases curtas sobre o que significa (máximo de cerca de 100 palavras). Markdown simples, sem tabelas.',
    'Proporções sempre em percentagem ou em "X de Y" (ex.: "mais de 80 %", "977 de 1196"); nunca em fracções escritas por extenso.',
    'Números à portuguesa: vírgula nas casas decimais (81,6 %).',
    payload.individualData
      ? 'Esta resposta contém uma listagem académica solicitada pelo administrador. Podes apresentar apenas os campos académicos presentes nos resultados, como nome do aluno, classe, turma, curso, posição, média e situação; nunca exponhas contactos nem outros dados pessoais.'
      : 'Não reveles dados pessoais individuais.',
    '',
    'RESPOSTA DIRECTA JÁ CALCULADA PELO SISTEMA (começa por ela, com os mesmos nomes e números; não digas que os nomes não estão disponíveis):',
    narrative.narrar(payload).reply.split('\n')[0],
    '',
    'RESULTADOS ANALÍTICOS VERIFICADOS:',
    formatMetricContext(payload),
    ...(context && aiMemory.buildContextBlock(context)
      ? ['', 'MEMÓRIA DA CONVERSA E DO UTILIZADOR:', aiMemory.buildContextBlock(context)]
      : []),
  ].join('\n');

  const response = await aiEngine.respond({
    assistant: 'bi',
    userId,
    instructions,
    input: [...aiEngine.normalizeHistory(history), { role: 'user', content: message }],
    maxOutputTokens: aiEngine.getMaxOutputTokens(),
  });

  return {
    reply: toAngolanPortuguese(response.text),
    mode: 'openai',
    model: response.model,
    usage: response.usage,
    costUsd: response.costUsd,
    reservedUsd: response.reservedUsd,
  };
}

async function reply({ message, history, userId = null, context = null }) {
  let cleanMessage = aiService.normalizeMessage(message);
  // "Sim" depois de uma sugestão ("Quer que veja também…?") executa-a.
  const sugestao = context && context.state && context.state.sugestao;
  if (sugestao && narrative.aceitaSugestao(cleanMessage)) cleanMessage = sugestao;
  if (!cleanMessage) {
    const error = new Error('Escreva uma mensagem.');
    error.status = 400;
    throw error;
  }
  if (cleanMessage.length > aiService.MAX_MESSAGE_LENGTH) {
    const error = new Error(`A mensagem não pode ultrapassar ${aiService.MAX_MESSAGE_LENGTH} caracteres.`);
    error.status = 413;
    throw error;
  }

  if (!analyticsDb.isConfigured()) {
    return {
      assistant: aiService.ASSISTANTS.bi,
      mode: 'mock',
      reply: buildUnavailableReply(),
      visuals: null,
      metric: null,
    };
  }

  // Mantém a intenção anterior quando o administrador faz uma pergunta de seguimento.
  // O estado guardado (classe, trimestre…) completa seguimentos cuja pergunta
  // original já saiu da janela de histórico.
  const effectiveMessage = aiMemory.applyStateToFollowUp(
    cleanMessage,
    aiAutonomy.resolveFollowUpMessage(cleanMessage, history),
    context && context.state
  );
  // Num seguimento sem indicador reconhecível (porque a pergunta original já
  // saiu do histórico), retoma o último indicador desta conversa.
  const rememberedMetric = context && context.state && context.state.metric
    ? aiMetrics.METRICS[context.state.metric]
    : null;
  const explaining = Boolean(rememberedMetric) && isExplanationRequest(cleanMessage);
  // "1 trimestre", "e na 10.ª classe?" mudam só o âmbito do último indicador.
  const scopeOnly = Boolean(rememberedMetric) && aiAutonomy.isScopeOnly(cleanMessage);
  // Depois do painel, "quem é?", "o nome", "faz o relatório" pedem o detalhe
  // do indicador de que se estava a falar (ex.: professores com notas em falta).
  const drill = rememberedMetric && !explaining ? drillDownMetric(cleanMessage, rememberedMetric, history) : null;
  const matched = drill ? drill
    : explaining || scopeOnly
    ? rememberedMetric
    : aiMetrics.matchMetric(effectiveMessage) ||
      (rememberedMetric && aiAutonomy.isFollowUpMessage(cleanMessage) ? rememberedMetric : null);
  if (!matched && aiAutonomy.isSmallTalk(cleanMessage) && !aiEngine.isEnabled()) {
    return {
      assistant: aiService.ASSISTANTS.bi,
      mode: 'deterministic',
      reply: buildSmallTalkReply(cleanMessage),
      visuals: null,
      metric: null,
    };
  }

  // Com IA, o que não é um indicador directo vira conversa (com ferramenta).
  if (!matched && aiEngine.isEnabled()) {
    try {
      return await converse({ message: cleanMessage, history, userId, context });
    } catch (error) {
      console.error('[AI bi] Conversa falhou:', error.code || error.message);
      if (error.code === 'AI_BUDGET_EXHAUSTED') throw error;
      // Em falha da IA, volta à lista de indicadores (sem números inventados).
    }
  }

  if (!matched) {
    return {
      assistant: aiService.ASSISTANTS.bi,
      mode: 'deterministic',
      reply: buildUnmatchedReply(effectiveMessage),
      visuals: null,
      metric: null,
      availableMetrics: aiMetrics.listMetrics(),
    };
  }

  let payload;
  try {
    payload = await aiMetrics.runMetric(
      matched.id,
      drill
        ? matched.name
        : explaining
        ? scopeFromState(matched.name, context && context.state)
        : scopeOnly ? `${matched.name} ${effectiveMessage}` : effectiveMessage
    );
  } catch (error) {
    console.error('[AI bi] Erro técnico na consulta analítica:', {
      metricId: matched.id,
      error: getSafeDatabaseErrorDetails(error),
      cause: getSafeDatabaseErrorDetails(error.cause),
    });

    if (error.code === 'ANALYTICS_DB_NOT_CONFIGURED') {
      return {
        assistant: aiService.ASSISTANTS.bi,
        mode: 'mock',
        reply: buildUnavailableReply(),
        visuals: null,
        metric: null,
      };
    }
    const wrapped = new Error(
      'Não foi possível calcular o indicador na ligação analítica. Verifique a disponibilidade da base de dados de leitura.'
    );
    wrapped.status = 503;
    wrapped.cause = error;
    throw wrapped;
  }

  payload.insights = aiInsights.buildInsights(payload);

  const visuals = {
    cards: payload.cards,
    insights: payload.insights,
    chart: payload.chart,
    table: payload.table,
    generatedAt: payload.generatedAt,
    metric: payload.metric,
  };

  const natural = narrative.narrar(payload);

  if (aiEngine.isEnabled()) {
    try {
      const interpreted = await interpretWithOpenAI(cleanMessage, history, payload, userId, context, explaining);
      return {
        assistant: aiService.ASSISTANTS.bi,
        mode: interpreted.mode,
        reply: interpreted.reply + (natural.suggestion && !explaining ? `\n\n${natural.reply.split('\n').pop()}` : ''),
        speech: natural.speech,
        suggestion: explaining ? null : natural.suggestion,
        model: interpreted.model,
        usage: interpreted.usage,
        costUsd: interpreted.costUsd,
        reservedUsd: interpreted.reservedUsd,
        visuals,
        metric: payload.metric,
      };
    } catch (error) {
      // Se a interpretação falhar, devolvemos o resultado determinístico com aviso.
      return {
        assistant: aiService.ASSISTANTS.bi,
        mode: 'deterministic',
        reply: natural.reply,
        speech: natural.speech,
        suggestion: natural.suggestion,
        visuals,
        metric: payload.metric,
        interpretationError: true,
      };
    }
  }

  return {
    assistant: aiService.ASSISTANTS.bi,
    mode: 'deterministic',
    reply: explaining ? buildPlainExplanation(payload) : natural.reply,
    speech: explaining ? null : natural.speech,
    suggestion: explaining ? null : natural.suggestion,
    visuals,
    metric: payload.metric,
  };
}

module.exports = {
  drillDownMetric,
  reply,
  converse,
  compactPayload,
  buildSmallTalkReply,
  CARD_MEANINGS,
  isExplanationRequest,
  buildPlainExplanation,
  buildDeterministicReply,
  buildUnavailableReply,
  formatMetricContext,
  buildInsights: aiInsights.buildInsights,
};
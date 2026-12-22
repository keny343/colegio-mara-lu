const analyticsDb = require('../../config/analyticsDatabase');
const aiMetrics = require('./ai.metrics');
const aiService = require('./ai.service');
const aiAutonomy = require('./ai.autonomy');
const aiInsights = require('./ai.insights');
const aiEngine = require('./ai.engine');
const aiMemory = require('./ai.memory');
const { toAngolanPortuguese } = require('./ai.language');


// Significado exacto de cada cartão, para a IA não tirar conclusões que os
// dados não permitem (ex.: "conta activa" não quer dizer "vai às aulas").
const CARD_MEANINGS = Object.freeze({
  'Alunos registados': 'Alunos registados: alunos com ficha no sistema, matriculados ou não.',
  'Alunos activos': 'Alunos activos: alunos cuja conta de acesso ao sistema está activa. Não diz se o aluno frequenta as aulas nem se usa o portal.',
  'Professores': 'Professores: contas com o perfil de professor.',
  'Cursos activos': 'Cursos activos: cursos marcados como activos no catálogo; não quer dizer que tenham alunos.',
  'Turmas activas': 'Turmas activas: turmas marcadas como activas; não diz quantos alunos têm.',
  'Disciplinas activas': 'Disciplinas activas: disciplinas do catálogo marcadas como activas.',
  'Matrículas activas': 'Matrículas activas: número de alunos com matrícula activa numa turma. Só estes estão matriculados.',
  'Inscrições': 'Inscrições: pedidos de inscrição recebidos (candidaturas), em qualquer estado.',
  'Resultados trimestrais completos': 'Resultados trimestrais completos: combinações aluno + disciplina + trimestre com todas as provas lançadas.',
  'Resultados incompletos': 'Resultados incompletos: combinações aluno + disciplina + trimestre a que falta pelo menos uma prova. Incompleto não é reprovado.',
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
    for (const card of payload.cards) {
      lines.push(`- ${card.label}: ${card.value}`);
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
  const catalogue = aiMetrics
    .listMetrics()
    .slice(0, 8)
    .map((item) => `• ${item.name}`)
    .join('\n');
  return [
    'Não identifiquei um indicador concreto na sua pergunta.',
    'Pode perguntar, por exemplo: total de alunos, alunos activos, distribuição por curso, matrículas por estado, taxa de aprovação (notas positivas) ou resumo executivo.',
    'Indicadores disponíveis:',
    catalogue,
    `Pergunta recebida: «${String(message || '').slice(0, 120)}».`,
  ].join('\n');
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
    'Explica de forma clara o significado dos números para a direcção, que não é da área de informática.',
    'Linguagem simples: nunca uses nomes de campos, tabelas, código ou valores técnicos (ex.: "ativo = 1", "registos aluno-disciplina-trimestre", "snapshot", "query", "SQL"). Diz "conta activa", "resultados de cada aluno por disciplina e trimestre", "fotografia de hoje".',
    'Português de Angola correcto (norma europeia): activo, activa, actual, efectivo, reflectir, direcção, projecto. Nunca "ativo", "atual", "refletindo", "você está acessando".',
    'Descreve só o que os números mostram. Não inventes causas nem consequências que os dados não provam (ex.: não digas que um aluno inactivo "não tem acesso ao portal" ou que os dados têm "boa qualidade"); no máximo, sugere o que vale a pena verificar.',
    'Se houver a leitura "Poucos dados", começa por esse aviso e não tires conclusões sobre o colégio a partir das percentagens.',
    'Se os dados forem insuficientes, declara-o explicitamente.',
    'Não repitas a lista de valores: o sistema já mostra os cartões, a tabela e o gráfico. Dá o resultado principal numa frase e depois 2 ou 3 frases curtas sobre o que significa (máximo de cerca de 100 palavras). Markdown simples, sem tabelas.',
    payload.individualData
      ? 'Esta resposta contém uma listagem académica solicitada pelo administrador. Podes apresentar apenas os campos académicos presentes nos resultados, como nome do aluno, classe, turma, curso, posição, média e situação; nunca exponhas contactos nem outros dados pessoais.'
      : 'Não reveles dados pessoais individuais.',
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
  const cleanMessage = aiService.normalizeMessage(message);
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
  const matched = explaining
    ? rememberedMetric
    : aiMetrics.matchMetric(effectiveMessage) ||
      (rememberedMetric && aiAutonomy.isFollowUpMessage(cleanMessage) ? rememberedMetric : null);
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
      explaining ? scopeFromState(matched.name, context && context.state) : effectiveMessage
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

  if (aiEngine.isEnabled()) {
    try {
      const interpreted = await interpretWithOpenAI(cleanMessage, history, payload, userId, context, explaining);
      return {
        assistant: aiService.ASSISTANTS.bi,
        mode: interpreted.mode,
        reply: interpreted.reply,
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
        reply:
          buildDeterministicReply(payload) +
          ' (A interpretação pela IA falhou; estes valores vêm directamente da consulta analítica.)',
        visuals,
        metric: payload.metric,
        interpretationError: true,
      };
    }
  }

  return {
    assistant: aiService.ASSISTANTS.bi,
    mode: 'deterministic',
    reply: explaining ? buildPlainExplanation(payload) : buildDeterministicReply(payload),
    visuals,
    metric: payload.metric,
  };
}

module.exports = {
  reply,
  CARD_MEANINGS,
  isExplanationRequest,
  buildPlainExplanation,
  buildDeterministicReply,
  buildUnavailableReply,
  formatMetricContext,
  buildInsights: aiInsights.buildInsights,
};
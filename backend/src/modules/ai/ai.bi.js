const analyticsDb = require('../../config/analyticsDatabase');
const aiMetrics = require('./ai.metrics');
const aiService = require('./ai.service');
const aiAutonomy = require('./ai.autonomy');
const aiInsights = require('./ai.insights');
const aiEngine = require('./ai.engine');
const aiMemory = require('./ai.memory');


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

async function interpretWithOpenAI(message, history, payload, userId = null, context = null) {
  const instructions = [
    'És o Assistente de Business Intelligence do Colégio Mara e Lu.',
    'Recebeste resultados analíticos já calculados no backend. Usa apenas esses valores.',
    'Não inventes métricas, percentagens, rankings ou tendências ausentes dos dados.',
    'As leituras automáticas fornecidas pelo backend são cálculos determinísticos derivados destes resultados. Podes explicá-las, mas não afirmes que uma recomendação foi executada.',
    'Explica de forma clara, em português de Angola, o significado dos números para a direcção.',
    'Menciona sempre a definição, a fonte e o período do indicador.',
    'Se os dados forem insuficientes, declara-o explicitamente.',
    'Sê conciso (cerca de 150 palavras): diz primeiro o resultado principal e depois o que significa. Podes usar Markdown simples (listas e **negrito**), sem tabelas — o sistema já mostra a tabela e o gráfico.',
    'Escreve em português de Angola correcto.',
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
    reply: response.text,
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
  const matched = aiMetrics.matchMetric(effectiveMessage) ||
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
    payload = await aiMetrics.runMetric(matched.id, effectiveMessage);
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
      const interpreted = await interpretWithOpenAI(cleanMessage, history, payload, userId, context);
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
    reply: buildDeterministicReply(payload),
    visuals,
    metric: payload.metric,
  };
}

module.exports = {
  reply,
  buildDeterministicReply,
  buildUnavailableReply,
  formatMetricContext,
  buildInsights: aiInsights.buildInsights,
};
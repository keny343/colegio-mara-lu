const analyticsDb = require('../../config/analyticsDatabase');
const aiBudget = require('./ai.budget');
const aiMetrics = require('./ai.metrics');
const aiService = require('./ai.service');
const aiAutonomy = require('./ai.autonomy');
const aiInsights = require('./ai.insights');

const MAX_OUTPUT_TOKENS = aiBudget.MAX_OUTPUT_TOKENS;
const OPENAI_TIMEOUT_MS = 30000;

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

async function interpretWithOpenAI(message, history, payload, userId = null) {
  const model = process.env.OPENAI_MODEL || 'gpt-6-luna';
  const pricing = aiBudget.getModelPricing(model);
  if (!pricing) {
    const error = new Error('O modelo configurado não está autorizado no controlo de custos.');
    error.status = 503;
    throw error;
  }

  const instructions = [
    'És o Assistente de Business Intelligence do Colégio Mara e Lu.',
    'Recebeste resultados analíticos já calculados no backend. Usa apenas esses valores.',
    'Não inventes métricas, percentagens, rankings ou tendências ausentes dos dados.',
    'As leituras automáticas fornecidas pelo backend são cálculos determinísticos derivados destes resultados. Podes explicá-las, mas não afirmes que uma recomendação foi executada.',
    'Explica de forma clara, em português de Angola, o significado dos números para a direcção.',
    'Menciona sempre a definição, a fonte e o período do indicador.',
    'Se os dados forem insuficientes, declara-o explicitamente.',
    payload.individualData
      ? 'Esta resposta contém uma listagem académica solicitada pelo administrador. Podes apresentar apenas os campos académicos presentes nos resultados, como nome do aluno, classe, turma, curso, posição, média e situação; nunca exponhas contactos nem outros dados pessoais.'
      : 'Não reveles dados pessoais individuais.',
    '',
    'RESULTADOS ANALÍTICOS VERIFICADOS:',
    formatMetricContext(payload),
  ].join('\n');

  const cleanHistory = aiService.normalizeHistory(history);
  const inputChars =
    instructions.length +
    String(message || '').length +
    cleanHistory.reduce((total, item) => total + item.content.length, 0);
  const reservedCost = aiBudget.estimateCostUsd({
    inputChars,
    outputTokens: MAX_OUTPUT_TOKENS,
    model,
  });
  const reservationId = await aiBudget.reserveBudget(reservedCost, { assistant: 'bi', userId, model });

  try {
    const response = await globalThis.fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        instructions,
        input: [...cleanHistory, { role: 'user', content: message }],
        max_output_tokens: MAX_OUTPUT_TOKENS,
        store: false,
      }),
      signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
    });

    if (!response.ok) {
      await aiBudget.settleBudget(reservationId, reservedCost, { estimated: true });
      const error = new Error('O serviço de IA não conseguiu interpretar os indicadores.');
      error.status = response.status === 429 ? 503 : 502;
      throw error;
    }

    const body = await response.json();
    const output = aiService.extractOutputText(body);
    if (!output) {
      await aiBudget.settleBudget(reservationId, reservedCost, { estimated: true });
      const error = new Error('O serviço de IA devolveu uma interpretação vazia.');
      error.status = 502;
      throw error;
    }

    const actualCost = body.usage
      ? aiBudget.calculateActualCost(
          {
            inputTokens: body.usage.input_tokens,
            outputTokens: body.usage.output_tokens,
          },
          model
        )
      : reservedCost;

    await aiBudget.settleBudget(
      reservationId,
      actualCost == null ? reservedCost : actualCost,
      {
        usage: body.usage
          ? {
              inputTokens: Number(body.usage.input_tokens) || 0,
              outputTokens: Number(body.usage.output_tokens) || 0,
            }
          : null,
        estimated: !body.usage,
      }
    );

    return {
      reply: output,
      mode: 'openai',
      model,
      usage: body.usage
        ? {
            inputTokens: Number(body.usage.input_tokens) || 0,
            outputTokens: Number(body.usage.output_tokens) || 0,
            totalTokens: Number(body.usage.total_tokens) || 0,
          }
        : null,
      costUsd: actualCost == null ? reservedCost : actualCost,
      reservedUsd: reservedCost,
    };
  } catch (error) {
    if (error.status) throw error;
    try {
      await aiBudget.settleBudget(reservationId, reservedCost, { estimated: true });
    } catch (_) {
      // Mantém a reserva se a liquidação falhar.
    }
    throw error;
  }
}

async function reply({ message, history, userId = null }) {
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
  const effectiveMessage = aiAutonomy.resolveFollowUpMessage(cleanMessage, history);
  const matched = aiMetrics.matchMetric(effectiveMessage);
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

  if (aiService.isOpenAIEnabled()) {
    try {
      const interpreted = await interpretWithOpenAI(cleanMessage, history, payload, userId);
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

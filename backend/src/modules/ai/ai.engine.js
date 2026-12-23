/**
 * Motor de IA partilhado pelos três assistentes (Geral, Institucional e BI).
 *
 * Centraliza o que antes estava repetido em ai.service.js, ai.bi.js e
 * ai.institutional.agent.js:
 *  - activação da OpenAI e resolução do modelo configurado;
 *  - normalização do histórico enviado ao modelo;
 *  - sessões com consumo medido: reserva → chamadas → liquidação/libertação;
 *  - diagnóstico da configuração, sem expor segredos.
 *
 * Não conhece prompts nem regras de negócio: cada assistente continua a
 * decidir o que pergunta ao modelo.
 */
const aiBudget = require('./ai.budget');
const aiClient = require('./ai.client');
const aiProvider = require('./ai.provider');

const DEFAULT_MODEL = 'gpt-6-luna';
const MAX_MESSAGE_LENGTH = 4000;
const MAX_HISTORY_ITEMS = 10;

function isEnabled() {
  return (
    process.env.OPENAI_ENABLED === 'true' &&
    Boolean(aiProvider.getProvider()) &&
    Boolean(aiProvider.getApiKey()) &&
    typeof globalThis.fetch === 'function'
  );
}

function getConfiguredModel() {
  const configured = String(process.env.OPENAI_MODEL || '').trim();
  const provider = aiProvider.getProvider();
  return configured || (provider ? provider.defaultModel : DEFAULT_MODEL);
}

// Preço do modelo no fornecedor activo. Num plano gratuito o custo é 0, mas a
// reserva/liquidação e a auditoria continuam a ser registadas.
function getPricing(model) {
  const provider = aiProvider.getProvider();
  if (provider && provider.free) return { input: 0, output: 0 };
  return aiBudget.getModelPricing(model);
}

// Devolve o modelo apenas se tiver preços definidos no controlo de orçamento.
function resolveModel() {
  const model = getConfiguredModel();
  if (!getPricing(model)) {
    const error = new Error('O modelo configurado não está autorizado no controlo de custos.');
    error.status = 503;
    error.code = 'AI_MODEL_NOT_PRICED';
    throw error;
  }
  return model;
}

// Limite de tokens de saída. Na OpenAI (paga) mantém-se 400, como no
// orçamento; num plano gratuito sobe para 1200, porque os modelos de
// raciocínio gastam parte do limite a "pensar" e as respostas ficavam cortadas.
// AI_MAX_OUTPUT_TOKENS permite ajustar (100–2000).
function getMaxOutputTokens() {
  const configured = Number.parseInt(process.env.AI_MAX_OUTPUT_TOKENS, 10);
  if (Number.isInteger(configured)) return Math.min(2000, Math.max(100, configured));
  const provider = aiProvider.getProvider();
  return provider && provider.free ? 1200 : aiBudget.MAX_OUTPUT_TOKENS;
}

function estimateCost({ inputChars, outputTokens, model }) {
  return aiBudget.estimateCostUsd({ inputChars, outputTokens, model, pricing: getPricing(model) });
}

function normalizeHistory(history, { maxItems = MAX_HISTORY_ITEMS } = {}) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((item) =>
      item &&
      (item.role === 'user' || item.role === 'assistant') &&
      typeof item.content === 'string' &&
      item.content.trim()
    )
    .slice(-maxItems)
    .map((item) => ({
      role: item.role,
      content: item.content.trim().slice(0, MAX_MESSAGE_LENGTH),
    }));
}

function toUsage(raw) {
  if (!raw) return null;
  return {
    inputTokens: Number(raw.input_tokens) || 0,
    outputTokens: Number(raw.output_tokens) || 0,
    totalTokens: Number(raw.total_tokens) || 0,
  };
}

function inputLength(instructions, input) {
  return String(instructions || '').length +
    (Array.isArray(input) ? input : []).reduce(
      (total, item) => total +
        String(item?.content || '').length +
        String(item?.output || '').length +
        String(item?.arguments || '').length,
      0
    );
}

/**
 * Abre uma sessão com consumo medido. Uma sessão pode fazer várias chamadas
 * (por exemplo, planear e depois responder) sob uma única reserva.
 *
 *   const session = await openSession({ assistant, userId, model, reservedCost });
 *   try {
 *     const r = await session.call({ instructions, input, maxOutputTokens });
 *     const cost = await session.finish();
 *   } catch (error) {
 *     await session.fail(error);
 *     throw error;
 *   }
 *
 * Regras de liquidação (inalteradas em relação à implementação anterior):
 *  - sucesso: cobra o custo real; sem dados de consumo, cobra a reserva;
 *  - falha recusada pelo fornecedor (billable === false) sem consumo: liberta;
 *  - falha com consumo conhecido: cobra o consumo real;
 *  - falha sem prova de consumo (timeout, 5xx): cobra a reserva.
 *  - se a gravação da liquidação falhar, a reserva fica activa (mais seguro).
 */
async function openSession({ assistant, userId = null, model, reservedCost }) {
  const reservationId = await aiBudget.reserveBudget(reservedCost, { assistant, userId, model });
  const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  let calls = 0;
  let unknownUsage = false;
  let closed = false;

  const addUsage = (raw) => {
    const parsed = toUsage(raw);
    if (!parsed) return;
    usage.inputTokens += parsed.inputTokens;
    usage.outputTokens += parsed.outputTokens;
    usage.totalTokens += parsed.totalTokens;
  };

  async function call({ instructions, input, maxOutputTokens = getMaxOutputTokens(), tools = null }) {
    if (closed) throw new Error('A sessão de IA já foi encerrada.');
    calls += 1;
    try {
      const response = await aiClient.createResponse({ model, instructions, input, maxOutputTokens, tools });
      addUsage(response.usage);
      if (!response.usage) unknownUsage = true;
      return {
        text: response.text,
        usage: toUsage(response.usage),
        toolCalls: response.toolCalls || [],
      };
    } catch (error) {
      if (error.usage) addUsage(error.usage);
      else if (error.billable !== false) unknownUsage = true;
      throw error;
    }
  }

  function chargeableCost() {
    if (unknownUsage) return { cost: reservedCost, estimated: true };
    const actual = aiBudget.calculateActualCost(usage, model, getPricing(model));
    return actual == null
      ? { cost: reservedCost, estimated: true }
      : { cost: actual, estimated: false };
  }

  // Liquida uma sessão bem-sucedida. Lança 503 se o custo não puder ser gravado.
  async function finish() {
    closed = true;
    const { cost, estimated } = chargeableCost();
    try {
      await aiBudget.settleBudget(reservationId, cost, {
        usage: estimated ? null : { ...usage },
        estimated,
      });
    } catch (_) {
      const error = new Error(
        'A resposta foi processada, mas não foi possível confirmar o registo do consumo. Tente novamente mais tarde.'
      );
      error.status = 503;
      error.code = 'AI_BUDGET_SETTLE_FAILED';
      throw error;
    }
    return { costUsd: cost, estimated, usage: { ...usage } };
  }

  // Fecha uma sessão falhada. Nunca lança: a reserva mantém-se se a BD falhar.
  async function fail() {
    if (closed) return;
    closed = true;
    try {
      if (!unknownUsage && usage.totalTokens === 0 && usage.inputTokens === 0 && usage.outputTokens === 0) {
        await aiBudget.releaseBudget(reservationId);
        return;
      }
      const { cost, estimated } = chargeableCost();
      await aiBudget.settleBudget(
        reservationId,
        cost,
        estimated ? { estimated: true } : { usage: { ...usage }, estimated: false }
      );
    } catch (_) {
      // A reserva permanece activa e será cobrada ao expirar.
    }
  }

  return {
    reservationId,
    model,
    reservedCost,
    usage,
    call,
    finish,
    fail,
    get calls() { return calls; },
  };
}

/**
 * Atalho para o caso mais comum: uma única chamada ao modelo.
 * Devolve { text, model, usage, costUsd, reservedUsd }.
 */
async function respond({
  assistant,
  userId = null,
  instructions,
  input,
  maxOutputTokens = getMaxOutputTokens(),
  reserveMultiplier = 1,
}) {
  const model = resolveModel();
  const reservedCost = estimateCost({
    inputChars: inputLength(instructions, input) * reserveMultiplier,
    outputTokens: maxOutputTokens * reserveMultiplier,
    model,
  });
  const session = await openSession({ assistant, userId, model, reservedCost });

  let response;
  try {
    response = await session.call({ instructions, input, maxOutputTokens });
  } catch (error) {
    await session.fail(error);
    throw error;
  }

  const settled = await session.finish();
  return {
    text: response.text,
    model,
    usage: response.usage,
    costUsd: settled.costUsd,
    reservedUsd: reservedCost,
  };
}

const MAX_TOOL_ROUNDS = 3;

/**
 * Conversa com ferramentas (function calling), sob uma única reserva.
 *
 * O modelo pode pedir até MAX_TOOL_ROUNDS rondas de ferramentas; cada pedido
 * é executado por `execute(name, args)` (que verifica permissões) e o
 * resultado volta ao modelo. Se esgotar as rondas, faz-se uma última chamada
 * sem ferramentas para obrigar a uma resposta.
 *
 * Devolve { text, model, usage, costUsd, reservedUsd, toolsUsed }.
 */
async function respondWithTools({
  assistant,
  userId = null,
  instructions,
  input,
  tools,
  execute,
  maxRounds = MAX_TOOL_ROUNDS,
  maxOutputTokens = getMaxOutputTokens(),
}) {
  if (!Array.isArray(tools) || !tools.length) {
    const plain = await respond({ assistant, userId, instructions, input, maxOutputTokens });
    return { ...plain, toolsUsed: [] };
  }

  const model = resolveModel();
  // Reserva para todas as rondas possíveis (cada uma reenvia a conversa).
  const reservedCost = estimateCost({
    inputChars: (inputLength(instructions, input) + JSON.stringify(tools).length + 6000) * (maxRounds + 1),
    outputTokens: maxOutputTokens * (maxRounds + 1),
    model,
  });
  const session = await openSession({ assistant, userId, model, reservedCost });
  const conversation = [...input];
  const toolsUsed = [];

  try {
    let response = null;
    for (let round = 0; round <= maxRounds; round += 1) {
      const lastRound = round === maxRounds;
      try {
        response = await session.call({
          instructions,
          input: conversation,
          maxOutputTokens,
          tools: lastRound ? null : tools,
        });
      } catch (error) {
        // Se o fornecedor recusar o pedido com ferramentas (400, sem consumo),
        // responde-se sem elas em vez de falhar a conversa.
        if (round !== 0 || error.code !== 'OPENAI_HTTP_400') throw error;
        console.warn('[AI] O fornecedor recusou o pedido com ferramentas; a responder sem elas.');
        response = await session.call({ instructions, input: conversation, maxOutputTokens });
        break;
      }
      if (!response.toolCalls.length) break;

      for (const call of response.toolCalls) {
        toolsUsed.push(call.name);
        const result = await execute(call.name, call.arguments);
        conversation.push(
          { type: 'function_call', call_id: call.callId, name: call.name, arguments: call.arguments },
          { type: 'function_call_output', call_id: call.callId, output: typeof result === 'string' ? result : JSON.stringify(result) }
        );
      }
    }

    if (!response || !response.text) {
      const error = new Error('O serviço de IA devolveu uma resposta vazia.');
      error.status = 502;
      error.code = 'AI_TOOLS_NO_ANSWER';
      throw error;
    }

    const settled = await session.finish();
    return {
      text: response.text,
      model,
      usage: settled.usage,
      costUsd: settled.costUsd,
      reservedUsd: reservedCost,
      toolsUsed,
    };
  } catch (error) {
    await session.fail(error);
    throw error;
  }
}

// Converte falhas técnicas numa mensagem segura para o utilizador.
function toPublicError(cause) {
  const timedOut = cause?.name === 'TimeoutError' || cause?.name === 'AbortError';
  const error = new Error(
    timedOut
      ? 'O serviço de IA demorou demasiado tempo a responder. Tente novamente.'
      : cause?.message || 'Falha ao contactar o serviço de IA.'
  );
  error.status = Number.isInteger(cause?.status) ? cause.status : 503;
  if (typeof cause?.code === 'string') error.code = cause.code;
  if (cause && cause.retryAfterSeconds !== undefined) error.retryAfterSeconds = cause.retryAfterSeconds;
  else if (timedOut) error.code = 'OPENAI_TIMEOUT';
  return error;
}

/**
 * Estado do motor, sem segredos. Com { probe: true }, confirma junto do
 * fornecedor que a chave é aceite e que o modelo existe (GET /models/:id),
 * pedido que não gera consumo de tokens.
 */
async function getStatus({ probe = false } = {}) {
  const model = getConfiguredModel();
  const provider = aiProvider.getProvider();
  const status = {
    enabledFlag: process.env.OPENAI_ENABLED === 'true',
    providerId: provider ? provider.id : null,
    providerSupported: Boolean(provider),
    freePlan: Boolean(provider && provider.free),
    apiKeyConfigured: Boolean(aiProvider.getApiKey(provider)),
    fetchAvailable: typeof globalThis.fetch === 'function',
    model,
    modelSource: String(process.env.OPENAI_MODEL || '').trim() ? 'OPENAI_MODEL' : 'default',
    modelPriced: Boolean(getPricing(model)),
    maxOutputTokens: getMaxOutputTokens(),
    mode: isEnabled() ? 'openai' : 'mock',
    provider: { status: 'skipped' },
  };

  if (probe && isEnabled()) {
    try {
      const result = await aiClient.retrieveModel(model);
      status.provider = result.ok
        ? { status: 'ok' }
        : { status: 'error', code: result.code };
    } catch (error) {
      status.provider = {
        status: 'error',
        code: error?.name === 'TimeoutError' ? 'OPENAI_TIMEOUT' : 'OPENAI_UNREACHABLE',
      };
    }
  }

  return status;
}

module.exports = {
  DEFAULT_MODEL,
  MAX_MESSAGE_LENGTH,
  MAX_HISTORY_ITEMS,
  isEnabled,
  getConfiguredModel,
  resolveModel,
  normalizeHistory,
  toUsage,
  getPricing,
  estimateCost,
  getMaxOutputTokens,
  inputLength,
  openSession,
  respond,
  respondWithTools,
  MAX_TOOL_ROUNDS,
  toPublicError,
  getStatus,
};

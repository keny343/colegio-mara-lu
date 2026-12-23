/**
 * Cliente único da Responses API (OpenAI ou fornecedor compatível, ver
 * ai.provider.js). Não conhece orçamento nem assistentes: faz a chamada e
 * classifica a falha.
 */
const aiProvider = require('./ai.provider');

const TIMEOUT_MS = 30000;
const TRUNCATED_NOTICE = '_(Resposta interrompida por ter atingido o limite de tamanho. Escreve «continua» para eu completar.)_';
const PROBE_TIMEOUT_MS = 10000;
// Pedidos recusados antes de o modelo ser executado: não geram consumo.
const NOT_BILLED_STATUS = new Set([400, 401, 403, 404, 422]);

function extractOutputText(payload) {
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text.trim();
  }

  const parts = [];
  for (const item of Array.isArray(payload.output) ? payload.output : []) {
    if (item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const content of item.content) {
      if (content.type === 'output_text' && typeof content.text === 'string') {
        parts.push(content.text);
      }
    }
  }

  return parts.join('\n').trim();
}

function clientError(message, { status, code, billable, usage = null }) {
  return Object.assign(new Error(message), { status, code, billable, usage });
}

function requireProvider() {
  const provider = aiProvider.getProvider();
  if (!provider) {
    throw clientError('O fornecedor de IA configurado não é suportado.', {
      status: 503,
      code: 'AI_PROVIDER_UNSUPPORTED',
      billable: false,
    });
  }
  return provider;
}

// Pedidos de ferramenta ("function_call") devolvidos pelo modelo.
function extractToolCalls(payload) {
  return (Array.isArray(payload.output) ? payload.output : [])
    .filter((item) => item && item.type === 'function_call' && item.name)
    .map((item) => ({
      callId: item.call_id || item.id,
      name: item.name,
      arguments: typeof item.arguments === 'string' ? item.arguments : JSON.stringify(item.arguments || {}),
    }));
}

async function createResponse({ model, instructions, input, maxOutputTokens, tools = null }) {
  const provider = requireProvider();
  const body = {
    model,
    instructions,
    input,
    max_output_tokens: maxOutputTokens,
  };
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  // Não guardar a conversa no fornecedor (parâmetro só existe na OpenAI).
  if (provider.supportsStore) body.store = false;
  const reasoning = aiProvider.reasoningFor(model);
  if (reasoning) body.reasoning = reasoning;

  const response = await globalThis.fetch(`${provider.baseUrl}/responses`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${aiProvider.getApiKey(provider)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    const error = clientError('O serviço de IA não conseguiu processar o pedido.', {
      status: response.status === 429 ? 503 : 502,
      code: `OPENAI_HTTP_${response.status}`,
      billable: !NOT_BILLED_STATUS.has(response.status),
    });
    // Limite por minuto do fornecedor: quanto tempo pede para esperar.
    if (response.status === 429) {
      const header = response.headers && typeof response.headers.get === 'function'
        ? response.headers.get('retry-after') : null;
      const seconds = Number.parseFloat(header);
      error.retryAfterSeconds = Number.isFinite(seconds) ? seconds : null;
    }
    throw error;
  }

  const payload = await response.json();
  const text = extractOutputText(payload);
  const toolCalls = extractToolCalls(payload);
  if (toolCalls.length) {
    return { text, usage: payload.usage || null, toolCalls };
  }
  if (!text) {
    const truncated = payload.incomplete_details?.reason === 'max_output_tokens';
    throw clientError('O serviço de IA devolveu uma resposta vazia.', {
      status: 502,
      code: truncated ? 'OPENAI_OUTPUT_LIMIT' : 'OPENAI_EMPTY_OUTPUT',
      billable: true,
      usage: payload.usage || null,
    });
  }

  // Resposta cortada pelo limite: devolve o que veio, com aviso, em vez de a
  // apresentar como completa.
  if (payload.incomplete_details?.reason === 'max_output_tokens') {
    return {
      text: `${text}\n\n${TRUNCATED_NOTICE}`,
      usage: payload.usage || null,
      truncated: true,
    };
  }

  return { text, usage: payload.usage || null };
}

// Confirma que a chave é aceite e que o modelo existe. Não gera consumo de tokens.
async function retrieveModel(model) {
  const provider = requireProvider();
  // O id pode ter "/" (ex.: openai/gpt-oss-120b); cada segmento é codificado.
  const modelPath = String(model).split('/').map(encodeURIComponent).join('/');
  const response = await globalThis.fetch(`${provider.baseUrl}/models/${modelPath}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${aiProvider.getApiKey(provider)}` },
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  if (response.ok) return { ok: true };
  const code = response.status === 401 || response.status === 403
    ? 'OPENAI_AUTH_REJECTED'
    : response.status === 404
      ? 'OPENAI_MODEL_NOT_FOUND'
      : `OPENAI_HTTP_${response.status}`;
  return { ok: false, code };
}

module.exports = {
  createResponse,
  retrieveModel,
  extractOutputText,
  extractToolCalls,
  TIMEOUT_MS,
  TRUNCATED_NOTICE,
};
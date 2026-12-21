/**
 * Cliente único da Responses API da OpenAI.
 * Não conhece orçamento nem assistentes: faz a chamada e classifica a falha.
 */
const RESPONSES_URL = 'https://api.openai.com/v1/responses';
const MODELS_URL = 'https://api.openai.com/v1/models';
const TIMEOUT_MS = 30000;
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

async function createResponse({ model, instructions, input, maxOutputTokens }) {
  const response = await globalThis.fetch(RESPONSES_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      instructions,
      input,
      max_output_tokens: maxOutputTokens,
      store: false,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    throw clientError('O serviço de IA não conseguiu processar o pedido.', {
      status: response.status === 429 ? 503 : 502,
      code: `OPENAI_HTTP_${response.status}`,
      billable: !NOT_BILLED_STATUS.has(response.status),
    });
  }

  const payload = await response.json();
  const text = extractOutputText(payload);
  if (!text) {
    const truncated = payload.incomplete_details?.reason === 'max_output_tokens';
    throw clientError('O serviço de IA devolveu uma resposta vazia.', {
      status: 502,
      code: truncated ? 'OPENAI_OUTPUT_LIMIT' : 'OPENAI_EMPTY_OUTPUT',
      billable: true,
      usage: payload.usage || null,
    });
  }

  return { text, usage: payload.usage || null };
}

// Confirma que a chave é aceite e que o modelo existe. Não gera consumo de tokens.
async function retrieveModel(model) {
  const response = await globalThis.fetch(`${MODELS_URL}/${encodeURIComponent(model)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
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

module.exports = { createResponse, retrieveModel, extractOutputText, TIMEOUT_MS };
/**
 * Fornecedores de IA suportados. Todos falam a Responses API da OpenAI.
 *
 * AI_PROVIDER escolhe o fornecedor (por omissão "openai"). A lista é fechada:
 * não se aceita um URL arbitrário vindo do ambiente, para que a chave nunca
 * seja enviada para outro destino.
 *
 *   openai — https://api.openai.com/v1, chave em OPENAI_API_KEY (pago)
 *   groq   — https://api.groq.com/openai/v1, chave em GROQ_API_KEY
 *            (plano gratuito sem cartão; Responses API compatível, em beta)
 */
const PROVIDERS = Object.freeze({
  openai: Object.freeze({
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyEnv: 'OPENAI_API_KEY',
    defaultModel: 'gpt-6-luna',
    supportsStore: true,
    // Plano gratuito: sem custo por token (o orçamento continua a registar 0).
    free: false,
  }),
  groq: Object.freeze({
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyEnv: 'GROQ_API_KEY',
    defaultModel: 'openai/gpt-oss-120b',
    supportsStore: false,
    free: true,
  }),
});

function getProvider() {
  const id = String(process.env.AI_PROVIDER || 'openai').trim().toLowerCase();
  return PROVIDERS[id] || null;
}

function getApiKey(provider = getProvider()) {
  return provider ? process.env[provider.keyEnv] || '' : '';
}

// Modelos de raciocínio (gpt-oss, o-series) gastam tokens a "pensar"; com o
// limite de 400 tokens de saída, pede-se esforço baixo para sobrar resposta.
function reasoningFor(model) {
  const configured = String(process.env.AI_REASONING_EFFORT || '').trim().toLowerCase();
  if (['low', 'medium', 'high'].includes(configured)) return { effort: configured };
  return /gpt-oss|^o\d/i.test(String(model || '')) ? { effort: 'low' } : null;
}

module.exports = { PROVIDERS, getProvider, getApiKey, reasoningFor };

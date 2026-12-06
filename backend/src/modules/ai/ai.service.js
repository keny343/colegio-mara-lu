const aiBudget = require('./ai.budget');
const institutionalKnowledge = require('./ai.institutional');

const ASSISTANTS = Object.freeze({
  general: {
    id: 'general',
    label: 'Assistente geral',
  },
  institutional: {
    id: 'institutional',
    label: 'Assistente institucional',
  },
  bi: {
    id: 'bi',
    label: 'Assistente BI',
  },
});

const MAX_MESSAGE_LENGTH = 4000;
const DEFAULT_MODEL = 'gpt-6-luna';
const MAX_OUTPUT_TOKENS = aiBudget.MAX_OUTPUT_TOKENS;
const OPENAI_TIMEOUT_MS = 30000;

function normalizeMessage(message) {
  if (typeof message !== 'string') return '';
  return message.trim();
}

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((item) =>
      item &&
      (item.role === 'user' || item.role === 'assistant') &&
      typeof item.content === 'string' &&
      item.content.trim()
    )
    .slice(-10)
    .map((item) => ({
      role: item.role,
      content: item.content.trim().slice(0, MAX_MESSAGE_LENGTH),
    }));
}

function isOpenAIEnabled() {
  return (
    process.env.OPENAI_ENABLED === 'true' &&
    Boolean(process.env.OPENAI_API_KEY) &&
    typeof globalThis.fetch === 'function'
  );
}

function buildInstructions(assistant) {
  if (assistant === 'general') {
    return [
      'És o Assistente Geral integrado no sistema do Colégio Mara e Lu.',
      'Responde em português claro, preferencialmente português usado em Angola.',
      'Ajuda com explicações, tecnologia, programação, escrita e organização de ideias.',
      'Não afirmes que consultaste dados, documentos ou sistemas aos quais não recebeste acesso.',
      'Nunca solicites palavras-passe, tokens, chaves API ou outros segredos.',
    ].join(' ');
  }

  if (assistant === 'institutional') {
    return [
      'És o Assistente Institucional do Colégio Mara e Lu.',
      'Responde em português claro, preferencialmente português usado em Angola, com tom profissional, cordial e objectivo.',
      'Usa exclusivamente o contexto institucional fornecido nesta chamada para afirmações específicas sobre o colégio.',
      'O contexto distingue regras implementadas no sistema, catálogo activo e configuração de avaliação. Não apresentes regras do código como se fossem necessariamente um regulamento legal ou documento oficial aprovado.',
      'Não inventes propinas, calendários, prazos, contactos, documentos, regulamentos, cursos, disciplinas ou procedimentos.',
      'Se uma secção do catálogo ou configuração estiver indisponível, declara essa limitação e não preenchas a lacuna por suposição.',
      'Não afirmes que consultaste documentos que não foram fornecidos. Não reveles dados pessoais, notas individuais, matrículas, credenciais ou segredos.',
      'Quando a informação não estiver confirmada no contexto, orienta o utilizador a validar junto da administração.',
    ].join(' ');
  }

  if (assistant === 'bi') {
    return [
      'És o Assistente de Business Intelligence do Colégio Mara e Lu.',
      'Neste momento não recebeste resultados de consultas analíticas nem dados da base de dados.',
      'Não inventes métricas, totais, percentagens, rankings, tendências ou conclusões sobre alunos, notas, matrículas ou professores.',
      'Podes explicar como calcular ou interpretar um indicador, deixando claro que se trata de uma explicação geral e não de um resultado real da escola.',
      'Quando te pedirem um resultado real, informa que a ligação ao módulo analítico ainda não está disponível.',
    ].join(' ');
  }

  throw new Error('Assistente não suportado.');
}

function buildMockReply(assistant, message) {
  const normalized = message.toLocaleLowerCase('pt-PT');

  if (assistant === 'general') {
    return [
      'Estou a funcionar em modo de demonstração, sem ligação à API da OpenAI.',
      'Posso ajudar com explicações, organização de ideias, programação e escrita.',
      'Quando a API estiver configurada, passarei a produzir respostas geradas pelo modelo.',
    ].join(' ');
  }

  if (assistant === 'institutional') {
    if (normalized.includes('período') || normalized.includes('periodo')) {
      return 'No sistema académico, os períodos definidos são 1PP, 1PT, 2PP, 2PT, 3PP e 3PT. Para confirmar regras específicas de avaliação, consulte a regulamentação aplicável ou a administração.';
    }
    return [
      'Sou o assistente institucional do Colégio Mara e Lu.',
      'Neste momento estou em modo de demonstração e só posso confirmar informações institucionais já configuradas.',
      'Não vou inventar calendários, propinas, prazos ou procedimentos que ainda não estejam ligados a fontes oficiais do sistema.',
    ].join(' ');
  }

  if (assistant === 'bi') {
    return [
      'O Assistente BI está disponível em modo de demonstração.',
      'Ainda não está ligado às consultas analíticas da base de dados.',
      'Por isso, não apresentarei números, percentagens, rankings ou conclusões sobre alunos, notas, matrículas ou professores sem dados verificados.',
    ].join(' ');
  }

  throw new Error('Assistente não suportado.');
}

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

async function requestOpenAI(assistant, message, history, options = {}) {
  const model = process.env.OPENAI_MODEL || DEFAULT_MODEL;
  const instructions = assistant === 'institutional'
    ? [
        buildInstructions(assistant),
        institutionalKnowledge.buildRoleGuidance(options.userRole),
        'CONTEXTO INSTITUCIONAL ACTUALIZADO:',
        options.institutionalContext || 'Não foi possível obter contexto institucional dinâmico nesta chamada.',
      ].join('\\n\\n')
    : buildInstructions(assistant);
  const response = await globalThis.fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      instructions,
      input: [...history, { role: 'user', content: message }],
      max_output_tokens: MAX_OUTPUT_TOKENS,
      store: false,
    }),
    signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
  });

  if (!response.ok) {
    const error = new Error('O serviço de IA não conseguiu processar o pedido.');
    error.status = response.status === 429 ? 503 : 502;
    throw error;
  }

  const payload = await response.json();
  const output = extractOutputText(payload);

  if (!output) {
    const error = new Error('O serviço de IA devolveu uma resposta vazia.');
    error.status = 502;
    throw error;
  }

  return {
    assistant: ASSISTANTS[assistant],
    mode: 'openai',
    reply: output,
    model,
    usageRaw: payload.usage || null,
    usage: payload.usage
      ? {
          inputTokens: Number(payload.usage.input_tokens) || 0,
          outputTokens: Number(payload.usage.output_tokens) || 0,
          totalTokens: Number(payload.usage.total_tokens) || 0,
        }
      : null,
  };
}

async function reply({ assistant, message, history, userRole }) {
  if (!ASSISTANTS[assistant]) {
    const error = new Error('Assistente não suportado.');
    error.status = 404;
    throw error;
  }

  const cleanMessage = normalizeMessage(message);
  if (!cleanMessage) {
    const error = new Error('Escreva uma mensagem.');
    error.status = 400;
    throw error;
  }

  if (cleanMessage.length > MAX_MESSAGE_LENGTH) {
    const error = new Error(`A mensagem não pode ultrapassar ${MAX_MESSAGE_LENGTH} caracteres.`);
    error.status = 413;
    throw error;
  }

  // O BI não envia perguntas sem resultados analíticos verificados.
  // A ligação às consultas read-only será adicionada numa fase própria.
  if (assistant === 'bi') {
    return {
      assistant: ASSISTANTS[assistant],
      mode: 'mock',
      reply: buildMockReply(assistant, cleanMessage),
    };
  }

  if (!isOpenAIEnabled()) {
    return {
      assistant: ASSISTANTS[assistant],
      mode: 'mock',
      reply: buildMockReply(assistant, cleanMessage),
    };
  }

  try {
    const cleanHistory = normalizeHistory(history);
    // O contexto dinâmico é consultado apenas quando a integração real está activa.
    // Em modo de demonstração não há chamadas adicionais à base de dados nem à OpenAI.
    const institutionalContext = assistant === 'institutional'
      ? await institutionalKnowledge.getInstitutionalContext()
      : '';
    const model = process.env.OPENAI_MODEL || DEFAULT_MODEL;
    const pricing = aiBudget.getModelPricing(model);
    if (!pricing) {
      const error = new Error('O modelo configurado não está autorizado no controlo de custos.');
      error.status = 503;
      throw error;
    }

    const instructionText = assistant === 'institutional'
      ? [
          buildInstructions(assistant),
          institutionalKnowledge.buildRoleGuidance(userRole),
          institutionalContext,
        ].join('\\n')
      : buildInstructions(assistant);
    const inputChars = instructionText.length +
      cleanMessage.length +
      cleanHistory.reduce((total, item) => total + item.content.length, 0);
    const reservedCost = aiBudget.estimateCostUsd({
      inputChars,
      outputTokens: MAX_OUTPUT_TOKENS,
      model,
    });
    const reservationId = await aiBudget.reserveBudget(reservedCost);

    let result;
    try {
      result = await requestOpenAI(assistant, cleanMessage, cleanHistory, {
        userRole,
        institutionalContext,
      });
    } catch (requestError) {
      // Um timeout ou erro de rede não prova que a OpenAI não processou o pedido.
      // Contabilizamos a reserva para evitar devolver ao saldo um custo incerto.
      try {
        await aiBudget.settleBudget(reservationId, reservedCost);
      } catch (_) {
        // Se a base de dados estiver indisponível, mantemos a reserva activa.
        // Não a libertar é mais seguro do que subcontabilizar uma chamada possível.
      }
      throw requestError;
    }

    const actualCost = result.usageRaw
      ? aiBudget.calculateActualCost({
          inputTokens: result.usageRaw.input_tokens,
          outputTokens: result.usageRaw.output_tokens,
        }, model)
      : reservedCost;

    try {
      await aiBudget.settleBudget(
        reservationId,
        actualCost == null ? reservedCost : actualCost
      );
    } catch (_) {
      // A chamada foi bem-sucedida. Nunca libertar a reserva se a gravação do
      // custo falhar; a reserva permanece como protecção temporária do orçamento.
      const error = new Error(
        'A resposta foi processada, mas não foi possível confirmar o registo do consumo. Tente novamente mais tarde.'
      );
      error.status = 503;
      throw error;
    }

    delete result.usageRaw;
    return result;
  } catch (cause) {
    const error = new Error(
      cause.name === 'TimeoutError' || cause.name === 'AbortError'
        ? 'O serviço de IA demorou demasiado tempo a responder. Tente novamente.'
        : cause.message || 'Falha ao contactar o serviço de IA.'
    );
    error.status = Number.isInteger(cause.status) ? cause.status : 503;
    throw error;
  }
}

module.exports = {
  ASSISTANTS,
  MAX_MESSAGE_LENGTH,
  normalizeMessage,
  normalizeHistory,
  buildMockReply,
  buildInstructions,
  isOpenAIEnabled,
  extractOutputText,
  reply,
};

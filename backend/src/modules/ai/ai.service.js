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

function normalizeMessage(message) {
  if (typeof message !== 'string') return '';
  return message.trim();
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

async function reply({ assistant, message }) {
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

  // A primeira fase funciona sem créditos e sem chamadas externas.
  // A integração real será adicionada atrás deste serviço central.
  return {
    assistant: ASSISTANTS[assistant],
    mode: 'mock',
    reply: buildMockReply(assistant, cleanMessage),
  };
}

module.exports = {
  ASSISTANTS,
  MAX_MESSAGE_LENGTH,
  normalizeMessage,
  buildMockReply,
  reply,
};

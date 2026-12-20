/**
 * Helpers determinísticos de autonomia partilhados pelos três assistentes.
 * Resolve perguntas curtas de seguimento sem substituir nem alterar o histórico.
 */
function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-PT')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const FOLLOW_UP_PREFIX = /^(?:e\b|entao\b|agora\b|tambem\b|nesse\b|nessa\b|neste\b|nesta\b|por que\b|porque\b|faz o mesmo\b|repete\b|continua\b|detalha\b|explica melhor\b|compara com\b|mostra os outros\b|mostra as outras\b|onde (?:acompanho|consulto|vejo|encontro|fica)\b|como (?:acompanho|consulto|vejo|continuo)\b|qual e o proximo passo\b|e depois\b)/;
const TRIMESTER_SCOPE = /\b(?:(?:no|na|do|da|ate(?: ao| o)?)\s+)?(?:primeiro|primeira|segundo|segunda|terceiro|terceira|1(?:\s*(?:o|a))?|2(?:\s*(?:o|a))?|3(?:\s*(?:o|a))?)\s+trimestre\b/;
const CLASS_SCOPE = /\b(?:(?:classe|serie)\s+\d{1,2}|\d{1,2}\s*(?:a|o)?\s*(?:classe|serie)|(?:primeira|primeiro|segunda|segundo|terceira|terceiro|quarta|quarto|quinta|quinto|sexta|sexto|setima|setimo|oitava|oitavo|nona|nono|decima|decimo|decima primeira|decima segunda|decima terceira)\s+classe)\b/;
const TURMA_SCOPE = /\bturma\s+[a-z0-9]+(?:\s+[a-z])?\b/;

function removeScope(previous, current, pattern) {
  if (!pattern.test(current)) return previous;
  return previous.replace(new RegExp(pattern.source, 'g'), ' ').replace(/\s+/g, ' ').trim();
}

function stripSupersededScopes(previous, current) {
  let result = normalizeText(previous);
  const next = normalizeText(current);
  result = removeScope(result, next, TRIMESTER_SCOPE);
  result = removeScope(result, next, CLASS_SCOPE);
  result = removeScope(result, next, TURMA_SCOPE);
  return result.replace(/\s+/g, ' ').trim();
}

function appendFollowUp(context, followUp) {
  const base = stripSupersededScopes(context, followUp);
  const continuation = normalizeText(followUp);
  return [base, continuation].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Reconstitui a pergunta-base a partir do histórico e aplica os seguimentos
 * pela ordem em que ocorreram. Assim, vários seguimentos não perdem a intenção
 * inicial e substituem apenas o filtro explicitamente alterado.
 */
function resolveFollowUpMessage(message, history) {
  const current = normalizeText(message);
  if (!current || current.length > 140 || !FOLLOW_UP_PREFIX.test(current)) {
    return String(message || '').trim();
  }

  let context = '';
  if (Array.isArray(history)) {
    for (const item of history) {
      if (!item || item.role !== 'user' || typeof item.content !== 'string' || !item.content.trim()) {
        continue;
      }
      const priorMessage = normalizeText(item.content);
      if (!priorMessage) continue;
      context = !context || !FOLLOW_UP_PREFIX.test(priorMessage)
        ? priorMessage
        : appendFollowUp(context, priorMessage);
    }
  }

  if (!context) return String(message || '').trim();

  const previous = stripSupersededScopes(context, current);
  if (!previous || previous === current) return String(message || '').trim();
  return (previous + ' ' + current).replace(/\s+/g, ' ').trim().slice(0, 500);
}

module.exports = {
  normalizeText,
  resolveFollowUpMessage,
};

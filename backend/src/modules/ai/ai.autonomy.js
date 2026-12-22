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

const FOLLOW_UP_PREFIX = /^(?:e\b|entao\b|agora\b|tambem\b|nesse\b|nessa\b|neste\b|nesta\b|por que\b|porque\b|faz o mesmo\b|repete\b|continua\b|detalha\b|explica melhor\b|compara com\b|mostra os outros\b|mostra as outras\b|onde (?:acompanho|consulto|vejo|encontro|fica)\b|como (?:acompanho|consulto|vejo|continuo)\b|qual e o proximo passo\b|e depois\b|isso e (?:bom|mau|normal|preocupante)\b|esta bom\b|estou bem\b)/;
const TRIMESTER_SCOPE = /\b(?:(?:no|na|do|da|ate(?: ao| o)?)\s+)?(?:primeiro|primeira|segundo|segunda|terceiro|terceira|1(?:\s*(?:o|a))?|2(?:\s*(?:o|a))?|3(?:\s*(?:o|a))?)\s+trimestre\b/;
const CLASS_SCOPE = /\b(?:(?:classe|serie)\s+\d{1,2}|\d{1,2}\s*(?:a|o)?\s*(?:classe|serie)|(?:primeira|primeiro|segunda|segundo|terceira|terceiro|quarta|quarto|quinta|quinto|sexta|sexto|setima|setimo|oitava|oitavo|nona|nono|decima|decimo|decima primeira|decima segunda|decima terceira)\s+classe)\b/;
const TURMA_SCOPE = /\bturma\s+[a-z0-9]+(?:\s+[a-z])?\b/;

// Cumprimentos e reacções curtas não abrem nem fecham um assunto: um
// seguimento depois de "olá" ou "obrigado" continua o tema anterior.
const SMALL_TALK = /^(?:ola|oi|bom dia|boa tarde|boa noite|hey|hello|ok|okay|certo|entendi|percebi|obrigad[oa]|muito obrigad[oa]|valeu|fixe|beleza|tudo bem|como estas|como esta)(?:\s+(?:assistente|obrigad[oa]|tudo bem))*$/;

function isSmallTalk(message) {
  return SMALL_TALK.test(normalizeText(message));
}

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
// Uma mensagem que é só um âmbito ("1 trimestre", "e na 10.ª classe?",
// "turma 10A") continua a pergunta anterior com esse âmbito.
function isScopeOnly(normalized) {
  const rest = normalized
    .replace(new RegExp(TRIMESTER_SCOPE.source, 'g'), ' ')
    .replace(new RegExp(CLASS_SCOPE.source, 'g'), ' ')
    .replace(new RegExp(TURMA_SCOPE.source, 'g'), ' ')
    .replace(/\b(e|no|na|do|da|para|o|a|so|apenas|agora|entao)\b/g, ' ')
    .trim();
  return rest === '' && normalized !== '';
}

function isFollowUpMessage(message) {
  const normalized = normalizeText(message);
  if (normalized && normalized.length <= 60 && isScopeOnly(normalized)) return true;
  if (!normalized || normalized.length > 140 || !FOLLOW_UP_PREFIX.test(normalized)) return false;

  // Conjunções como "E..." assinalam continuação mesmo quando nomeiam
  // uma entidade nova ("E quantos professores?"). Já "Onde consulto as notas?"
  // é uma pergunta completa e não deve herdar o tema anterior.
  if (/^(?:e|entao|agora|tambem|nesse|nessa|neste|nesta|por que|porque)\b/.test(normalized)) {
    return true;
  }

  const independentTopic = /\b(?:nota|notas|avaliacao|avaliacoes|falta|faltas|matricula|matriculas|aluno|alunos|professor|professores|turma|turmas|disciplina|disciplinas|curso|cursos|senha|palavra passe|credencial|inscricao|inscricoes|propina|pagamento|horario|horarios)\b/;
  return !independentTopic.test(normalized);
}

function resolveFollowUpMessage(message, history) {
  const current = normalizeText(message);
  if (!isFollowUpMessage(current)) return String(message || '').trim();

  const userMessages = Array.isArray(history)
    ? history.filter((item) =>
        item && item.role === 'user' &&
        typeof item.content === 'string' && item.content.trim()
      )
    : [];

  if (!userMessages.length) return String(message || '').trim();

  // Reconstitui apenas a sequência contígua do assunto mais recente.
  // Mensagens anteriores de outros assuntos nunca entram no novo contexto.
  const sequence = [];
  for (let index = userMessages.length - 1; index >= 0; index -= 1) {
    const prior = normalizeText(userMessages[index].content);
    if (!prior || isSmallTalk(prior)) continue;
    sequence.push(prior);
    if (!isFollowUpMessage(prior)) break;
  }

  const ordered = sequence.reverse();
  let context = ordered.shift() || '';
  for (const priorFollowUp of ordered) {
    context = appendFollowUp(context, priorFollowUp);
  }

  if (!context) return String(message || '').trim();
  const previous = stripSupersededScopes(context, current);
  if (!previous || previous === current) return String(message || '').trim();
  return (previous + ' ' + current).replace(/\s+/g, ' ').trim().slice(0, 500);
}

module.exports = {
  normalizeText,
  isScopeOnly: (message) => isScopeOnly(normalizeText(message)),
  isSmallTalk,
  isFollowUpMessage,
  resolveFollowUpMessage,
};

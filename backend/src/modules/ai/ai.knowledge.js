/**
 * Base de conhecimento dos assistentes (Fase 4) — pesquisa sem serviços externos.
 *
 * Fontes (backend/knowledge/fontes.json):
 *  - "sistema": regras que o sistema aplica de facto. Têm prioridade.
 *  - "legislacao": resumos de diplomas oficiais publicados (Decretos Executivos
 *    do MED, Lei de Bases), com referência e ligação. São informativos: o
 *    assistente diz que o caso concreto deve ser confirmado com a secretaria.
 *
 * A pesquisa é local e determinística (palavras-chave com pesos, sem acentos),
 * por isso não gasta tokens nem depende de embeddings pagos.
 */
const fs = require('fs');
const path = require('path');

const SOURCES_FILE = path.join(__dirname, '..', '..', '..', 'knowledge', 'fontes.json');
const MAX_RESULTS = 3;
const MIN_SCORE = 2;

const STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas', 'de', 'do', 'da', 'dos', 'das',
  'em', 'no', 'na', 'nos', 'nas', 'por', 'para', 'pra', 'com', 'sem', 'e', 'ou',
  'que', 'qual', 'quais', 'quando', 'como', 'onde', 'se', 'ao', 'aos', 'eu', 'me',
  'meu', 'minha', 'meus', 'minhas', 'ele', 'ela', 'isso', 'isto', 'esta', 'este',
  'sao', 'e', 'ser', 'tem', 'ter', 'ha', 'pode', 'posso', 'devo', 'sobre', 'mais',
  'muito', 'ja', 'nao', 'sim', 'lhe', 'voce', 'quanto', 'quantos', 'quantas',
]);

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ºª°]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Raiz simples: corta plurais e terminações verbais frequentes.
function stem(word) {
  if (word.length <= 3 || /^\d+$/.test(word)) return word;
  return word
    .replace(/(coes|soes)$/, 'c')
    .replace(/(cao|sao)$/, 'c')
    .replace(/(mente)$/, '')
    .replace(/(ado|ada|ados|adas|ido|ida|amos|emos|am|em|ei|ou|ar|er|ir)$/, '')
    .replace(/(es|s)$/, '');
}

function tokenize(text) {
  return normalize(text)
    .split(' ')
    .filter((w) => w && !STOPWORDS.has(w))
    .map(stem)
    .filter(Boolean);
}

let cache = null;

function validateSource(item, index) {
  const required = ['slug', 'tipo', 'titulo', 'referencia', 'texto'];
  for (const key of required) {
    if (!item || typeof item[key] !== 'string' || !item[key].trim()) {
      throw new Error(`Fonte ${index} sem o campo "${key}".`);
    }
  }
  if (!['sistema', 'legislacao'].includes(item.tipo)) {
    throw new Error(`Fonte ${item.slug} com tipo inválido.`);
  }
}

function buildIndex(sources) {
  return sources.map((item, index) => {
    validateSource(item, index);
    const keywords = new Set(tokenize(`${item.titulo} ${item.palavras_chave || ''}`));
    const body = new Set(tokenize(item.texto));
    return { ...item, keywords, body };
  });
}

function loadSources(file = SOURCES_FILE) {
  if (cache && cache.file === file) return cache.index;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(raw)) throw new Error('fontes.json deve ser uma lista.');
  const index = buildIndex(raw);
  cache = { file, index };
  return index;
}

function setSourcesForTests(sources) {
  cache = { file: SOURCES_FILE, index: buildIndex(sources) };
}

function resetCache() {
  cache = null;
}

function scoreItem(item, terms, classNumbers) {
  let score = 0;
  for (const term of terms) {
    if (item.keywords.has(term)) score += 2;
    else if (item.body.has(term)) score += 1;
  }
  // Classe referida na pergunta (ex.: "9.ª classe") pesa a favor da fonte que a cita.
  for (const n of classNumbers) {
    if (item.keywords.has(n) || item.body.has(n)) score += 1;
  }
  return score;
}

function search(question, { limit = MAX_RESULTS, file } = {}) {
  const index = loadSources(file);
  const terms = [...new Set(tokenize(question))].filter((t) => !/^\d+$/.test(t));
  const classNumbers = [...new Set((normalize(question).match(/\b(1[0-3]|[1-9])\b/g) || []))];
  if (!terms.length) return [];

  return index
    .map((item) => ({ item, score: scoreItem(item, terms, classNumbers) }))
    .filter((r) => r.score >= MIN_SCORE)
    // Em empate, as regras do sistema vêm primeiro.
    .sort((a, b) => b.score - a.score || (a.item.tipo === 'sistema' ? -1 : 1))
    .slice(0, Math.max(1, Math.min(limit, 5)))
    .map(({ item, score }) => ({
      tipo: item.tipo,
      titulo: item.titulo,
      referencia: item.referencia,
      url: item.url || null,
      texto: item.texto,
      relevancia: score,
    }));
}

const AVISO_LEGISLACAO = 'Resumo informativo de legislação publicada. A forma como se aplica a um aluno concreto deve ser confirmada com a secretaria do colégio.';

function toToolResult(question) {
  const resultados = search(question);
  if (!resultados.length) {
    return {
      resultados: [],
      mensagem: 'Não encontrei esta regra nas fontes do colégio. Indique que deve confirmar com a secretaria.',
    };
  }
  const hasLaw = resultados.some((r) => r.tipo === 'legislacao');
  return {
    resultados,
    nota: [
      'Se uma regra do sistema e um resumo de legislação disserem coisas diferentes, explique a regra do sistema e acrescente que a legislação pode ter mudado.',
      hasLaw ? AVISO_LEGISLACAO : null,
      'Cite a referência (ex.: «Decreto Executivo n.º 106/26, art. 33.º») quando usar legislação.',
    ].filter(Boolean),
  };
}

// Resposta sem IA (modo de contingência): mostra a melhor fonte, com referência.
function buildDirectAnswer(question) {
  const [best, second] = search(question, { limit: 2 });
  if (!best) return null;
  const lines = [`**${best.titulo}**`, '', best.texto, '', `_Fonte: ${best.referencia}_`];
  if (second && second.tipo !== best.tipo) {
    lines.push('', `**${second.titulo}**`, '', second.texto, '', `_Fonte: ${second.referencia}_`);
  }
  if (best.tipo === 'legislacao' || (second && second.tipo === 'legislacao')) {
    lines.push('', AVISO_LEGISLACAO);
  }
  return lines.join('\n');
}

module.exports = {
  SOURCES_FILE,
  AVISO_LEGISLACAO,
  normalize,
  tokenize,
  loadSources,
  search,
  toToolResult,
  buildDirectAnswer,
  setSourcesForTests,
  resetCache,
};

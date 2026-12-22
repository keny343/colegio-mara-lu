/**
 * Correcção ortográfica mínima para português de Angola (norma de 1945,
 * usada no ensino angolano). Os modelos gratuitos escrevem muitas vezes com a
 * grafia brasileira ("ativo", "efetivamente", "atual"); aqui corrigimos as
 * palavras mais frequentes, só com limites de palavra, para não tocar em
 * "negativo", "relativo", "positivo", "criativo", etc.
 */

const CONTRACT = { o: 'ao', a: 'à', os: 'aos', as: 'às' };

const REPLACEMENTS = [
  // ativo / inativo / desativar / ativação / atividade
  [/\b(in|des|re)?ativ(o|a|os|as|ar|ou|ado|ada|ados|adas|am|e|em|ação|ações|idade|idades|amente)\b/gi, (m, pre = '', suf) => `${pre}activ${suf}`],
  [/\befetiv(o|a|os|as|amente|ar|ado|ada|idade)\b/gi, (m, suf) => `efectiv${suf}`],
  [/\batua(l|is|lmente|lizar|lizado|lizada|lizados|lizadas|lização|lizações)\b/gi, (m, suf) => `actua${suf}`],
  [/\brefleti(r|ndo|u|do|da)\b/gi, (m, suf) => `reflecti${suf}`],
  [/\breflete(m)?\b/gi, (m, suf = '') => `reflecte${suf}`],
  [/\bdire(ção|ções|tor|tora|tores|toras|to|ta|tos|tas|tamente|triz|trizes)\b/gi, (m, suf) => `direc${suf}`],
  [/\bproje(to|tos|tar|tado|tada|ção|ções)\b/gi, (m, suf) => `projec${suf}`],
  [/\b(a|re)?colet(ar|ado|ada|ivo|iva|ivos|ivas|a|as)\b/gi, (m, pre = '', suf) => `${pre}colect${suf}`],
  [/\bcorret(o|a|os|as|amente)\b/gi, (m, suf) => `correct${suf}`],
  [/\bexat(o|a|os|as|amente|idão)\b/gi, (m, suf) => `exact${suf}`],
  [/\bfator(es)?\b/gi, (m, suf = '') => `factor${suf}`],
  [/\bseleç(ão|ões)\b/gi, (m, suf) => `selecç${suf}`],
  [/\bselecion(ar|ado|ada|ados|adas|e)\b/gi, (m, suf) => `seleccion${suf}`],
  [/\bação\b/gi, () => 'acção'],
  [/\bações\b/gi, () => 'acções'],
  [/\bobjetiv(o|a|os|as|amente)\b/gi, (m, suf) => `objectiv${suf}`],
  [/\b(acessar|acesse)\s+(o|a|os|as)\b/gi, (m, verb, art) => `${/e$/i.test(verb) ? 'aceda' : 'aceder'} ${CONTRACT[art.toLowerCase()]}`],
  [/\bacessar\b/gi, () => 'aceder a'],
  [/\bacesse\b/gi, () => 'aceda a'],
  [/\bcliqu?e(?=\s)/gi, () => 'carregue'],
  [/\bclicar\b/gi, () => 'carregar'],
  [/\busuários?\b/gi, (m) => (m.toLowerCase().endsWith('s') ? 'utilizadores' : 'utilizador')],
];

function keepCase(original, replacement) {
  if (original === original.toUpperCase() && original.length > 1) return replacement.toUpperCase();
  if (original[0] === original[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function toAngolanPortuguese(text) {
  if (typeof text !== 'string' || !text) return text;
  // Não mexe em código inline nem em ligações.
  return text
    .split(/(`[^`]*`|https?:\/\/\S+)/g)
    .map((part, index) => {
      if (index % 2 === 1) return part;
      let result = part;
      for (const [pattern, build] of REPLACEMENTS) {
        result = result.replace(pattern, (...args) => keepCase(args[0], build(...args)));
      }
      return result;
    })
    .join('');
}

module.exports = { toAngolanPortuguese };

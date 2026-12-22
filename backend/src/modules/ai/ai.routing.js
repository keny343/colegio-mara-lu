/**
 * Integração entre assistentes: quando a pergunta pertence a outro assistente
 * a que a pessoa tem acesso, a resposta termina com uma indicação curta.
 * Classificação determinística (sem IA) e só para perfis com acesso ao destino.
 */
const aiAccess = require('./ai.access');
const { normalizeText } = require('./ai.autonomy');

const NAMES = {
  general: 'Assistente Geral',
  institutional: 'Assistente Institucional',
  bi: 'Assistente BI',
};

const WHERE = {
  general: '«Assistente IA»',
  institutional: '«Assistentes IA» → Institucional',
  bi: '«Assistentes IA» → BI',
};

const PATTERNS = {
  // Análise, comparação, gráficos e relatórios.
  bi: /\b(grafico|graficos|compar(a|ar|acao)|evolucao|tendencia|relatorio|exportar|excel|pdf|painel|indicadores?|taxa de aprovacao|percentagem|estatisticas?|dashboard)\b/,
  // Regras, regulamentos e funcionamento da escola.
  institutional: /\b(regulamento|decreto|legislacao|lei de bases|regra de recurso|exame extraordinario|melhoria de nota|reclamar|reclamacao|cursos? que (o colegio|a escola) (tem|oferece)|plano curricular)\b/,
  // Como usar o sistema (passos, páginas, contas).
  general: /\b(como (faco|fazer|posso|se faz)|onde (vejo|encontro|fica|consulto)|passo a passo|palavra.?passe|entrar na conta|fazer (a )?inscricao|carregar (o )?documento)\b/,
};

function suggestFor(assistant, message, user, result = {}) {
  if (!user || !message) return null;
  // Respostas já resolvidas com dados não precisam de encaminhamento.
  if (result.mode === 'data' || result.mode === 'memory') return null;
  const text = normalizeText(message);
  for (const target of ['bi', 'institutional', 'general']) {
    if (target === assistant) continue;
    if (!PATTERNS[target].test(text)) continue;
    if (!aiAccess.canUseAssistant(user.role, target)) continue;
    return {
      assistant: target,
      text: `_Dica: para isto, o ${NAMES[target]} responde melhor (${WHERE[target]})._`,
    };
  }
  return null;
}

module.exports = { suggestFor, NAMES };

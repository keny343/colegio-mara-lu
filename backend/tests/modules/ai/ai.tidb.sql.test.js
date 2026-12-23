/**
 * O TiDB (produção) não aceita subconsultas na condição ON de um JOIN
 * ("ON condition doesn't support subqueries yet"). O MariaDB dos testes
 * aceita, por isso este teste lê o SQL e falha se aparecer esse padrão.
 */
const fs = require('fs');
const path = require('path');

const FILES = ['ai.metrics.js', 'ai.metrics.institutional.js', 'ai.interventions.js', 'ai.tools.js', 'ai.alerts.js', 'ai.decision.js', 'ai.metrics.extra.js'];
const ON_WITH_SUBQUERY = /\bON\b(?:(?!\b(?:JOIN|WHERE|UNION|GROUP|ORDER|LIMIT)\b)[\s\S])*?\(\s*SELECT\b/i;

describe('SQL compatível com o TiDB', () => {
  test.each(FILES)('%s não tem subconsultas na condição ON', (file) => {
    const src = fs.readFileSync(path.join(__dirname, '../../../src/modules/ai', file), 'utf8');
    const queries = src.match(/`[^`]*\bJOIN\b[^`]*`/g) || [];
    const offending = queries.filter((q) => ON_WITH_SUBQUERY.test(q.replace(/--[^\n]*/g, '')));
    expect(offending).toEqual([]);
  });
});

const db = require('../../config/database');

const PERIODS = ['1PP', '1PT', '2PP', '2PT', '3PP', '3PT'];

const BASE_RULES = [
  'Os períodos académicos configurados no sistema são 1PP, 1PT, 2PP, 2PT, 3PP e 3PT.',
  'O sistema organiza os seis períodos em três trimestres: parcial e trimestral em cada trimestre.',
  'Na 1.ª à 6.ª classe, a escala de notas é de 0 a 10 e a classificação mínima de aprovação por disciplina é 5.',
  'Na 7.ª à 13.ª classe, a escala de notas é de 0 a 20 e a classificação mínima de aprovação por disciplina é 10.',
  'A média final ponderada, quando existe Exame Nacional ou Defesa Final, é calculada com 70% da média da escola e 30% da nota do exame ou defesa.',
  'A utilização de Exame Nacional (identificado no sistema como 7.ª prova) ou Defesa Final depende da configuração definida para a classe e, quando aplicável, para o curso.',
  'Quando a média final ponderada fica abaixo do mínimo de aprovação, o sistema permite registar uma nota de 2.ª chamada; a decisão final depende dessa nota e das regras configuradas.',
  'Na 1.ª à 6.ª classe, o sistema não prevê recurso por disciplina: uma disciplina negativa conduz à reprovação da classe.',
  'Na 7.ª à 9.ª classe, até duas disciplinas negativas podem seguir para recurso, excepto quando as negativas são simultaneamente Língua Portuguesa e Matemática; três ou mais negativas conduzem à reprovação directa.',
  'Na 10.ª à 13.ª classe, até três disciplinas negativas podem seguir para recurso, excepto quando incluem simultaneamente Língua Portuguesa e uma disciplina nuclear/chave do curso; quatro ou mais negativas conduzem à reprovação directa.',
];

function formatRows(rows, formatter, maxLength) {
  if (!Array.isArray(rows) || rows.length === 0) return 'Sem registos activos encontrados.';
  return rows.map(formatter).join('\n').slice(0, maxLength);
}

async function querySafely(label, sql) {
  try {
    const [rows] = await db.query(sql);
    return { label, available: true, rows };
  } catch (error) {
    // A falta de uma tabela ou indisponibilidade temporária não deve impedir
    // respostas baseadas nas regras académicas que já estão no código.
    return { label, available: false, rows: [], reason: error.code || 'QUERY_FAILED' };
  }
}

/**
 * Reúne apenas informação institucional não pessoal.
 * Todas as consultas são SELECT e não incluem alunos, notas individuais,
 * utilizadores, contactos, credenciais ou dados de autenticação.
 */
async function getInstitutionalContext() {
  const [courses, subjects, evaluation] = await Promise.all([
    querySafely(
      'Cursos activos',
      'SELECT nome, descricao FROM cursos WHERE ativo = 1 ORDER BY nome LIMIT 100'
    ),
    querySafely(
      'Disciplinas activas',
      `SELECT d.nome, c.nome AS curso_nome, d.serie_min, d.serie_max, d.disciplina_chave,
              (SELECT GROUP_CONCAT(dc.serie_classe ORDER BY dc.serie_classe SEPARATOR ',')
                 FROM disciplina_classes dc WHERE dc.disciplina_id = d.id) AS classes_csv
       FROM disciplinas d
       LEFT JOIN cursos c ON c.id = d.curso_id
       WHERE d.ativo = 1
       ORDER BY (c.nome IS NULL), c.nome, d.nome
       LIMIT 200`
    ),
    querySafely(
      'Configuração de avaliação',
      `SELECT ca.serie_classe, c.nome AS curso_nome,
              ca.exame_nacional, ca.defesa_final
       FROM config_avaliacao ca
       LEFT JOIN cursos c ON c.id = ca.curso_id
       ORDER BY ca.serie_classe, c.nome
       LIMIT 100`
    ),
  ]);

  const courseText = formatRows(
    courses.rows,
    (row) => `- ${row.nome}${row.descricao ? `: ${row.descricao}` : ''}`,
    5000
  );
  const subjectText = formatRows(
    subjects.rows,
    (row) => {
      const classes = row.classes_csv
        ? ` (classes ${String(row.classes_csv).split(',').map((n) => Number(n) === 0 ? 'Pré' : n).join(', ')})`
        : (row.serie_min != null || row.serie_max != null
          ? ` (classes ${row.serie_min ?? 'não definida'}–${row.serie_max ?? 'não definida'})`
          : '');
      const course = row.curso_nome ? ` — curso: ${row.curso_nome}` : '';
      const key = Number(row.disciplina_chave) === 1 ? ' [disciplina-chave]' : '';
      return `- ${row.nome}${course}${range}${key}`;
    },
    7000
  );
  const evaluationText = formatRows(
    evaluation.rows,
    (row) => {
      const type = Number(row.exame_nacional) === 1
        ? 'Exame Nacional (7.ª prova)'
        : Number(row.defesa_final) === 1
          ? 'Defesa Final'
          : 'Sem exame/defesa final configurado';
      return `- ${row.serie_classe}.ª classe${row.curso_nome ? ` — ${row.curso_nome}` : ''}: ${type}`;
    },
    4000
  );

  return [
    'REGRAS ACADÉMICAS IMPLEMENTADAS NO SISTEMA:',
    ...BASE_RULES.map((rule) => `- ${rule}`),
    '',
    'CATÁLOGO ACTUAL DE CURSOS:',
    courses.available ? courseText : 'Indisponível nesta consulta; não inventar cursos.',
    '',
    'CATÁLOGO ACTUAL DE DISCIPLINAS:',
    subjects.available ? subjectText : 'Indisponível nesta consulta; não inventar disciplinas.',
    '',
    'CONFIGURAÇÃO DE EXAME/DEFESA POR CLASSE E CURSO:',
    evaluation.available ? evaluationText : 'Indisponível nesta consulta; não presumir se existe exame ou defesa.',
    '',
    `PERÍODOS VÁLIDOS: ${PERIODS.join(', ')}.`,
  ].join('\n').slice(0, 16000);
}

function buildRoleGuidance(role) {
  if (role === 'aluno') {
    return 'O utilizador autenticado tem perfil de aluno. Explica regras gerais e orienta-o para o seu portal ou para a administração quando precisar de dados individuais. Nunca reveles dados de outros alunos nem afirmes consultar notas ou matrícula individual.';
  }
  if (role === 'professor') {
    return 'O utilizador autenticado tem perfil de professor. Dá orientação pedagógica e académica geral. Não reveles dados de alunos, notas individuais, turmas ou atribuições que não tenham sido fornecidos explicitamente por uma fonte autorizada.';
  }
  if (role === 'coordenador') {
    return 'O utilizador autenticado tem perfil de coordenador. Dá orientação académica geral, sem presumir acesso a cursos, ciclos, turmas ou dados fora do âmbito de coordenação.';
  }
  if (role === 'admin') {
    return 'O utilizador autenticado tem perfil de administrador. Podes explicar a configuração institucional disponibilizada no contexto, mas não exponhas dados pessoais nem segredos.';
  }
  return 'O perfil do utilizador não foi confirmado. Responde apenas com informação institucional geral e não reveles dados restritos.';
}

module.exports = {
  PERIODS,
  BASE_RULES,
  getInstitutionalContext,
  buildRoleGuidance,
};

/**
 * Ferramentas dos assistentes (Fase 5) — só de leitura.
 *
 * Regras:
 *  - Cada ferramenta declara os perfis e assistentes que a podem usar; a
 *    verificação é feita aqui, no backend, com o utilizador autenticado.
 *  - Sempre que possível, a ferramenta chama a MESMA função que a página do
 *    sistema usa (controladores existentes), com o utilizador autenticado.
 *    Assim aplica exactamente as mesmas permissões do ecrã.
 *  - O resultado é reduzido aos campos necessários: nunca contactos,
 *    documentos de identificação, palavras-passe ou dados de outros alunos.
 *  - O modelo nunca escreve SQL. `consultar_registos` usa consultas fixas,
 *    com filtros escolhidos de uma lista fechada e valores parametrizados.
 */
const db = require('../../config/database');
const rules = require('../../utils/academicoRules');
const institutionalKnowledge = require('./ai.institutional');
const knowledge = require('./ai.knowledge');

const MAX_RESULT_CHARS = 6000;
const LIST_LIMIT = 50;

// ---------------------------------------------------------------------------
// Adaptador: chama um controlador Express como se fosse um pedido do ecrã.
// ---------------------------------------------------------------------------

function callHandler(handler, { user, params = {}, query = {}, body = {} }) {
  return new Promise((resolve, reject) => {
    let statusCode = 200;
    const res = {
      status(code) { statusCode = code; return res; },
      json(payload) { resolve({ status: statusCode, body: payload }); return res; },
      send(payload) { resolve({ status: statusCode, body: payload }); return res; },
      setHeader() { return res; },
    };
    Promise.resolve(handler({ user, params, query, body, headers: {} }, res)).catch(reject);
  });
}

function denied(message) {
  return { erro: 'sem_permissao', mensagem: message };
}

function fromHandler(result, project) {
  if (result.status === 403) return denied(result.body?.message || 'Sem permissão.');
  if (result.status === 404) return { erro: 'nao_encontrado', mensagem: result.body?.message || 'Não encontrado.' };
  if (result.status >= 400) return { erro: 'indisponivel', mensagem: 'Não foi possível obter esta informação agora.' };
  return project(result.body);
}

// Lazy: os controladores carregam módulos pesados; só quando a ferramenta corre.
const controllers = {
  portal: () => require('../../controllers/alunoPortalController'),
  inscricoes: () => require('../../controllers/inscricoesController'),
  academico: () => require('../../controllers/academicoController'),
};

// ---------------------------------------------------------------------------
// Texto fixo das regras de avaliação (as mesmas de academicoRules)
// ---------------------------------------------------------------------------

const REGRAS_AVALIACAO = [
  'Períodos: 3 trimestres, cada um com uma prova parcial e uma trimestral (1PP, 1PT, 2PP, 2PT, 3PP, 3PT).',
  'Da 1.ª à 6.ª classe as notas vão de 0 a 10 e a disciplina é aprovada com pelo menos 5.',
  'Da 7.ª à 13.ª classe as notas vão de 0 a 20 e a disciplina é aprovada com pelo menos 10.',
  'Com Exame Nacional ou Defesa Final, a média final é 70% da média da escola e 30% da nota do exame/defesa; há 2.ª chamada se a média inicial ficar abaixo do mínimo.',
  'Recurso: da 1.ª à 6.ª classe não há recurso; da 7.ª à 9.ª pode ir a recurso com até duas negativas, excepto se forem Língua Portuguesa e Matemática ao mesmo tempo; da 10.ª à 13.ª até três negativas, excepto se incluírem Língua Portuguesa e uma disciplina-chave do curso.',
  'Um aluno sem todas as notas de um período fica "incompleto", não "reprovado".',
  'Estas são as regras implementadas no sistema; casos concretos devem ser confirmados com a administração.',
];

// ---------------------------------------------------------------------------
// consultar_registos: consultas fixas com filtros controlados
// ---------------------------------------------------------------------------

const ENTITIES = Object.freeze({
  alunos: {
    // Alunos com matrícula (permite filtrar por classe, curso, turma, ano).
    from: `FROM matriculas m
           JOIN alunos a ON a.id = m.aluno_id
           JOIN turmas t ON t.id = m.turma_id
           LEFT JOIN cursos c ON c.id = t.curso_id`,
    count: 'COUNT(DISTINCT a.id)',
    list: `DISTINCT a.nome AS aluno, a.sexo, t.serie_classe AS classe, t.nome AS turma, c.nome AS curso, m.ano_letivo, m.status AS estado_matricula`,
    order: 'a.nome',
    filters: {
      sexo: 'a.sexo = ?',
      classe: 't.serie_classe = ?',
      curso: 'c.nome LIKE ?',
      turma: 't.nome LIKE ?',
      ano_letivo: 'm.ano_letivo = ?',
      estado: 'm.status = ?',
    },
  },
  matriculas: {
    from: `FROM matriculas m
           JOIN alunos a ON a.id = m.aluno_id
           JOIN turmas t ON t.id = m.turma_id
           LEFT JOIN cursos c ON c.id = t.curso_id`,
    count: 'COUNT(*)',
    list: `a.nome AS aluno, t.nome AS turma, t.serie_classe AS classe, c.nome AS curso, m.ano_letivo, m.status AS estado`,
    order: 'm.ano_letivo DESC, a.nome',
    filters: {
      classe: 't.serie_classe = ?',
      curso: 'c.nome LIKE ?',
      turma: 't.nome LIKE ?',
      ano_letivo: 'm.ano_letivo = ?',
      estado: 'm.status = ?',
    },
  },
  turmas: {
    from: 'FROM turmas t LEFT JOIN cursos c ON c.id = t.curso_id',
    base: 't.ativo = 1',
    count: 'COUNT(*)',
    list: 't.nome AS turma, t.serie_classe AS classe, c.nome AS curso, t.ano_letivo, t.turno',
    order: 't.ano_letivo DESC, t.serie_classe, t.nome',
    filters: {
      classe: 't.serie_classe = ?',
      curso: 'c.nome LIKE ?',
      turma: 't.nome LIKE ?',
      ano_letivo: 't.ano_letivo = ?',
    },
  },
  professores: {
    from: `FROM usuarios u
           LEFT JOIN turma_professores tp ON tp.professor_id = u.id
           LEFT JOIN turmas t ON t.id = tp.turma_id
           LEFT JOIN disciplinas d ON d.id = tp.disciplina_id
           LEFT JOIN cursos c ON c.id = t.curso_id`,
    base: "u.role = 'professor' AND u.ativo = 1",
    count: 'COUNT(DISTINCT u.id)',
    list: `u.nome AS professor, GROUP_CONCAT(DISTINCT CONCAT(d.nome, ' (', t.nome, ')') ORDER BY d.nome, t.nome SEPARATOR '; ') AS disciplinas_e_turmas`,
    group: 'u.id, u.nome',
    order: 'u.nome',
    filters: {
      classe: 't.serie_classe = ?',
      curso: 'c.nome LIKE ?',
      turma: 't.nome LIKE ?',
      disciplina: 'd.nome LIKE ?',
      ano_letivo: 't.ano_letivo = ?',
    },
  },
  disciplinas: {
    from: 'FROM disciplinas d LEFT JOIN cursos c ON c.id = d.curso_id',
    base: 'd.ativo = 1',
    count: 'COUNT(*)',
    list: 'd.nome AS disciplina, c.nome AS curso, d.serie_min AS da_classe, d.serie_max AS ate_classe',
    order: 'd.nome',
    filters: {
      classe: '? BETWEEN COALESCE(d.serie_min, 0) AND COALESCE(d.serie_max, 13)',
      curso: 'c.nome LIKE ?',
      disciplina: 'd.nome LIKE ?',
    },
  },
  inscricoes: {
    from: `FROM inscricoes i
           JOIN alunos a ON a.id = i.aluno_id
           JOIN series s ON s.id = i.serie_id`,
    count: 'COUNT(*)',
    list: 'a.nome AS aluno, s.nome AS classe_pretendida, i.ano_letivo, i.status AS estado, DATE(i.data_inscricao) AS data_inscricao',
    order: 'i.data_inscricao DESC',
    filters: {
      curso: 's.curso LIKE ?',
      ano_letivo: 'i.ano_letivo = ?',
      estado: 'i.status = ?',
    },
  },
});

const LIKE_FILTERS = new Set(['curso', 'turma', 'disciplina']);
const NUMBER_FILTERS = new Set(['classe', 'ano_letivo']);

// Os nomes guardados têm acentos ("Informática") e o TiDB compara texto de
// forma exacta (maiúsculas e acentos contam). Antes de filtrar, o termo pedido
// ("informatica") é trocado pelo pedaço correspondente do nome real.
const NAME_SOURCES = {
  curso: 'SELECT nome FROM cursos WHERE ativo = 1',
  disciplina: 'SELECT DISTINCT nome FROM disciplinas WHERE ativo = 1',
  turma: 'SELECT nome FROM turmas WHERE ativo = 1',
};
const foldChar = (c) => (c === 'ª' ? 'a' : c === 'º' ? 'o' : c).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().charAt(0) || c;
const fold = (text) => Array.from(String(text || '')).map(foldChar).join('');

function matchStoredName(term, names) {
  const wanted = fold(String(term || '').trim().replace(/\s+/g, ' '));
  if (!wanted) return null;
  for (const name of names) {
    const chars = Array.from(String(name || ''));
    const folded = chars.map(foldChar).join('');
    const at = folded.indexOf(wanted);
    if (at >= 0) return chars.slice(at, at + Array.from(wanted).length).join('');
  }
  // Sem pontuação ("9 a" ↔ "9.ª A"): devolve o nome inteiro.
  // «ª»/«º» saem por inteiro: o texto normalizado da pergunta já os perdeu
  // («10.ª INF-A» → «10 inf a»).
  const bare = (t) => fold(String(t || '').replace(/[ªº]/g, '')).replace(/[^a-z0-9]/g, '');
  const wantedBare = bare(term);
  if (wantedBare.length >= 2) {
    const exact = names.find((n) => bare(n) === wantedBare);
    if (exact) return exact;
    const partial = names.find((n) => bare(n).includes(wantedBare));
    if (partial) return partial;
  }
  return null;
}

async function resolveLikeFilters(filtros = {}) {
  const out = { ...filtros };
  for (const name of Object.keys(NAME_SOURCES)) {
    if (!out[name] || typeof out[name] !== 'string') continue;
    try {
      const [rows] = await db.query(NAME_SOURCES[name]);
      const found = matchStoredName(out[name], rows.map((r) => r.nome));
      if (found) out[name] = found;
    } catch (_) { /* fica o termo original */ }
  }
  return out;
}

function buildQuery(entidade, operacao, filtros = {}) {
  const spec = ENTITIES[entidade];
  if (!spec) throw Object.assign(new Error(`Entidade não suportada: ${entidade}`), { toolInput: true });
  const where = spec.base ? [spec.base] : [];
  const params = [];
  const applied = {};
  for (const [name, raw] of Object.entries(filtros || {})) {
    if (raw === undefined || raw === null || raw === '') continue;
    const clause = spec.filters[name];
    if (!clause) {
      throw Object.assign(new Error(`O filtro "${name}" não se aplica a ${entidade}.`), { toolInput: true });
    }
    let value = raw;
    if (NUMBER_FILTERS.has(name)) {
      value = Number.parseInt(raw, 10);
      if (!Number.isInteger(value)) throw Object.assign(new Error(`Valor inválido para ${name}.`), { toolInput: true });
    } else {
      value = String(raw).trim().slice(0, 80);
      if (LIKE_FILTERS.has(name)) value = `%${value.replace(/[%_\\]/g, '')}%`;
    }
    where.push(clause);
    params.push(value);
    applied[name] = raw;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  if (operacao === 'contar') {
    return { sql: `SELECT ${spec.count} AS total ${spec.from} ${whereSql}`, params, applied };
  }
  const groupSql = spec.group ? `GROUP BY ${spec.group}` : '';
  return {
    sql: `SELECT ${spec.list} ${spec.from} ${whereSql} ${groupSql} ORDER BY ${spec.order} LIMIT ${LIST_LIMIT}`,
    params,
    applied,
  };
}

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

const ALL_ROLES = ['aluno', 'professor', 'coordenador', 'admin'];

const isStaff = (user) => rules.podeAcederInformacaoGeral(user);
const canSeeGrades = (user) => rules.podeAcederNotas(user);

const TOOLS = [
  {
    name: 'minha_situacao_academica',
    description: 'Matrícula, notas por disciplina e faltas do próprio aluno autenticado. Usa quando o aluno pergunta pelas suas notas, média, faltas ou turma.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    assistants: ['general'],
    allowed: (user) => user.role === 'aluno',
    async run(user) {
      const portal = controllers.portal();
      const [matricula, notas, faltas] = await Promise.all([
        callHandler(portal.minhaMatricula, { user }),
        callHandler(portal.minhasNotas, { user }),
        callHandler(portal.minhasFaltas, { user }),
      ]);
      const m = matricula.body?.matricula || null;
      const faltasLista = Array.isArray(faltas.body) ? faltas.body : [];
      return {
        matricula: m ? {
          ano_letivo: m.ano_letivo,
          estado: m.status,
          turma: m.turma_nome || null,
          classe: m.serie_classe || null,
          curso: m.curso_nome || null,
        } : null,
        notas: notas.body?.notas || [],
        media_geral: notas.body?.media_geral ?? null,
        escala: notas.body?.limites || null,
        faltas: {
          total: faltasLista.length,
          justificadas: faltasLista.filter((f) => f.justificativa).length,
          ultimas: faltasLista.slice(0, 10).map((f) => ({ data: f.data_falta, disciplina: f.disciplina, justificada: Boolean(f.justificativa) })),
        },
      };
    },
  },
  {
    name: 'meu_horario',
    description: 'Horário semanal das aulas do aluno autenticado (dia, hora, disciplina, sala). Usa quando o aluno pergunta pelo horário ou pelo calendário de aulas.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    assistants: ['general'],
    allowed: (user) => user.role === 'aluno',
    async run(user) {
      const result = await callHandler(controllers.portal().meusHorarios, { user });
      return fromHandler(result, (rows) => ({
        aulas: (Array.isArray(rows) ? rows : []).map((h) => ({
          dia: h.dia_semana,
          inicio: String(h.hora_inicio || '').slice(0, 5),
          fim: String(h.hora_fim || '').slice(0, 5),
          disciplina: h.disciplina,
          sala: h.sala || null,
        })),
      }));
    },
  },
  {
    name: 'horario',
    description: 'Horário semanal de uma turma (dia, hora, disciplina, sala, professor) ou, para um professor sem turma indicada, o seu próprio horário. Parâmetro turma: o nome da turma (ex.: «7.ª A»).',
    parameters: {
      type: 'object',
      properties: { turma: { type: 'string', description: 'Nome da turma, ex.: 7.ª A. Vazio = horário do próprio professor.' } },
      additionalProperties: false,
    },
    assistants: ['general', 'institutional'],
    allowed: (user) => ['professor', 'coordenador', 'admin'].includes(user.role),
    async run(user, input = {}) {
      return horarioStaff(user, input.turma || '');
    },
  },
  {
    name: 'minhas_disciplinas',
    description: 'Disciplinas da turma do aluno autenticado e o(s) professor(es) de cada uma. Usa quando o aluno pergunta pelas disciplinas ou por quem é o professor de alguma disciplina.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    assistants: ['general'],
    allowed: (user) => user.role === 'aluno',
    async run(user) {
      const result = await callHandler(controllers.portal().minhasDisciplinasAluno, { user });
      return fromHandler(result, (rows) => ({
        disciplinas: (Array.isArray(rows) ? rows : []).map((d) => ({
          disciplina: d.disciplina,
          professor: d.professor || null,
        })),
      }));
    },
  },
  {
    name: 'minhas_faltas',
    description: 'Faltas do próprio aluno por disciplina (total, justificadas, injustificadas) e o limite de faltas injustificadas por trimestre do regulamento, conforme as aulas por semana. Usa quando o aluno pergunta se tem faltas a mais.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    assistants: ['general'],
    allowed: (user) => user.role === 'aluno',
    async run(user) {
      const [alunos] = await db.query('SELECT id FROM alunos WHERE usuario_id = ? ORDER BY id LIMIT 1', [user.id]);
      if (!alunos.length) return { disciplinas: [], mensagem: 'Sem ficha de aluno.' };
      return faltasDoAluno(alunos[0].id);
    },
  },
  {
    name: 'meus_educandos',
    description: 'Para o encarregado: os alunos associados a esta conta, com turma, média geral, disciplinas com negativa e faltas. Só os alunos desta conta.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    assistants: ['general'],
    allowed: (user) => user.role === 'aluno',
    async run(user) {
      return { educandos: await educandosDaConta(user.id) };
    },
  },
  {
    name: 'minhas_inscricoes',
    description: 'Inscrições submetidas pela conta autenticada (aluno ou encarregado) e o estado de cada uma.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    assistants: ['general'],
    allowed: (user) => user.role === 'aluno',
    async run(user) {
      const result = await callHandler(controllers.inscricoes().minhasInscricoes, { user });
      return fromHandler(result, (rows) => ({
        inscricoes: (Array.isArray(rows) ? rows : []).slice(0, 20).map((i) => ({
          numero: i.id,
          aluno: i.aluno_nome,
          classe_pretendida: i.serie_nome,
          ano_letivo: i.ano_letivo,
          estado: i.status,
          data: i.data_inscricao,
          motivo_rejeicao: i.motivo_rejeicao || null,
        })),
      }));
    },
  },
  {
    name: 'estado_inscricao',
    description: 'Estado de uma inscrição recebida pelo colégio, pelo número da inscrição ou pelo nome do aluno. Só para a equipa da escola.',
    parameters: {
      type: 'object',
      properties: {
        numero: { type: 'integer', description: 'Número (id) da inscrição, se for conhecido.' },
        nome_aluno: { type: 'string', description: 'Nome ou parte do nome do aluno.' },
      },
      additionalProperties: false,
    },
    assistants: ['general', 'institutional'],
    allowed: isStaff,
    async run(user, args = {}) {
      if (args.numero) {
        const result = await callHandler(controllers.inscricoes().detalhesInscricao, {
          user,
          params: { id: String(args.numero) },
        });
        return fromHandler(result, (row) => ({
          numero: row.id,
          aluno: row.nome,
          classe_pretendida: row.serie_nome,
          ano_letivo: row.ano_letivo,
          estado: row.status,
          motivo_rejeicao: row.motivo_rejeicao || null,
          documentos: (row.documentos || []).map((d) => ({ tipo: d.tipo, estado: d.status })),
        }));
      }
      const nome = String(args.nome_aluno || '').trim();
      if (nome.length < 3) {
        return { erro: 'falta_informacao', mensagem: 'Indique o número da inscrição ou pelo menos 3 letras do nome do aluno.' };
      }
      const [rows] = await db.query(
        `SELECT i.id, a.nome, s.nome AS serie_nome, s.nivel, s.curso, i.ano_letivo, i.status, i.motivo_rejeicao,
                DATE(i.data_inscricao) AS data_inscricao
           FROM inscricoes i
           JOIN alunos a ON a.id = i.aluno_id
           JOIN series s ON s.id = i.serie_id
          WHERE a.nome LIKE ?
          ORDER BY i.data_inscricao DESC
          LIMIT 10`,
        [`%${nome.replace(/[%_\\]/g, '')}%`]
      );
      const coordenador = user.role === 'coordenador' || (user.role === 'professor' && rules.temEscopoCoordenacao(user));
      const visible = coordenador ? rows.filter((row) => rules.inscricaoNoAmbitoCoordenador(user, row)) : rows;
      return {
        inscricoes: visible.map((row) => ({
          numero: row.id,
          aluno: row.nome,
          classe_pretendida: row.serie_nome,
          ano_letivo: row.ano_letivo,
          estado: row.status,
          data: row.data_inscricao,
          motivo_rejeicao: row.motivo_rejeicao || null,
        })),
      };
    },
  },
  {
    name: 'listar_turmas',
    description: 'Turmas a que o utilizador tem acesso (para professores: as turmas e disciplinas que lecciona). Usa para descobrir o número (id) de uma turma antes de consultar notas ou pauta.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    assistants: ['general', 'institutional'],
    allowed: (user) => user.role === 'professor' || canSeeGrades(user) || isStaff(user),
    async run(user) {
      const academico = controllers.academico();
      if (user.role === 'professor' && !rules.temEscopoCoordenacao(user)) {
        const result = await callHandler(academico.minhasDisciplinas, { user });
        return fromHandler(result, (rows) => ({
          turmas: (Array.isArray(rows) ? rows : []).map((r) => ({
            turma_id: r.turma_id,
            turma: r.turma_nome,
            classe: r.serie_classe,
            curso: r.curso_nome,
            ano_letivo: r.ano_letivo,
            disciplina_id: r.disciplina_id,
            disciplina: r.disciplina_nome,
          })),
        }));
      }
      const result = await callHandler(academico.listarTurmas, {
        user,
        query: canSeeGrades(user) ? { scope: 'notas' } : {},
      });
      return fromHandler(result, (rows) => ({
        turmas: (Array.isArray(rows) ? rows : []).slice(0, 80).map((t) => ({
          turma_id: t.id,
          turma: t.nome,
          classe: t.serie_classe,
          curso: t.curso_nome,
          ano_letivo: t.ano_letivo,
          turno: t.turno,
        })),
      }));
    },
  },
  {
    name: 'alunos_em_risco',
    description: 'Alunos com médias negativas ou perto do mínimo e provas por lançar, nas turmas a que o utilizador tem acesso (professor: só as suas disciplinas). Opcional: turma_id para uma só turma.',
    parameters: {
      type: 'object',
      properties: { turma_id: { type: 'integer' } },
      additionalProperties: false,
    },
    assistants: ['general', 'institutional'],
    allowed: (user) => canSeeGrades(user) || user.role === 'professor',
    async run(user, args) {
      return alunosEmRisco(user, args && args.turma_id ? Number(args.turma_id) : null);
    },
  },
  {
    name: 'notas_da_turma',
    description: 'Notas de uma disciplina numa turma (as mesmas do ecrã de notas). Exige o número da turma e da disciplina; usa primeiro listar_turmas se não os souberes.',
    parameters: {
      type: 'object',
      properties: {
        turma_id: { type: 'integer' },
        disciplina_id: { type: 'integer' },
      },
      required: ['turma_id', 'disciplina_id'],
      additionalProperties: false,
    },
    assistants: ['general', 'institutional'],
    allowed: canSeeGrades,
    async run(user, args) {
      const result = await callHandler(controllers.academico().notasDaTurma, {
        user,
        params: { turma_id: String(args.turma_id), disciplina_id: String(args.disciplina_id) },
      });
      return fromHandler(result, (body) => ({
        turma: body.turma,
        escala: body.limites,
        alunos: (body.alunos || []).map((a) => ({
          aluno: a.aluno_nome,
          notas_por_periodo: a.periodos || {},
          situacao: a.situacao ?? 'incompleto',
          detalhe: a.avaliacao?.status || null,
          media: a.avaliacao?.media ?? a.avaliacao?.media_final ?? null,
        })),
      }));
    },
  },
  {
    name: 'notas_do_aluno',
    description: 'Notas de um aluno pelo nome, em todas as disciplinas que o utilizador pode ver: média de cada trimestre fechado, média actual e disciplinas com negativa. Parâmetro aluno: o nome (ou parte dele).',
    parameters: {
      type: 'object',
      properties: { aluno: { type: 'string', description: 'Nome do aluno, completo ou parcial.' } },
      required: ['aluno'],
      additionalProperties: false,
    },
    assistants: ['general', 'institutional'],
    allowed: (user) => canSeeGrades(user) || user.role === 'professor',
    async run(user, args = {}) {
      return notasDoAluno(user, args.aluno || '');
    },
  },
  {
    name: 'pauta_da_turma',
    description: 'Pauta final de uma turma: resultado de cada aluno (aprovado, recurso, reprovado ou incompleto) e disciplinas negativas ou em falta.',
    parameters: {
      type: 'object',
      properties: { turma_id: { type: 'integer' } },
      required: ['turma_id'],
      additionalProperties: false,
    },
    assistants: ['general', 'institutional'],
    allowed: canSeeGrades,
    async run(user, args) {
      const result = await callHandler(controllers.academico().pautaFinalTurma, {
        user,
        params: { turma_id: String(args.turma_id) },
      });
      return fromHandler(result, (body) => ({
        turma: body.turma,
        alunos: (body.alunos || []).map((a) => ({
          aluno: a.aluno_nome,
          resultado: a.resultado,
          negativas: (a.negativas || []).map((n) => n.nome),
          disciplinas_incompletas: (a.disciplinas_incompletas || []).map((d) => d.nome),
          motivo: a.motivo || null,
        })),
      }));
    },
  },
  {
    name: 'catalogo_academico',
    description: 'Cursos, disciplinas activas (com as classes) e configuração de Exame Nacional / Defesa Final por classe e curso.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    assistants: ['general', 'institutional'],
    allowed: () => true,
    async run() {
      return { catalogo: await institutionalKnowledge.getInstitutionalContext() };
    },
  },
  {
    name: 'regras_avaliacao',
    description: 'Regras de avaliação implementadas no sistema: escalas, aprovação, médias, exame/defesa, 2.ª chamada e recurso.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    assistants: ['general', 'institutional'],
    allowed: () => true,
    async run() {
      return { regras: REGRAS_AVALIACAO };
    },
  },
  {
    name: 'pesquisar_regulamentos',
    description: 'Pesquisa as regras do colégio e resumos da legislação angolana de avaliação (recurso, exame extraordinário, melhoria de nota, reclamação de notas, transição, faltas, exames nacionais, 2.ª chamada). Devolve trechos com a referência oficial. Usa para perguntas sobre regras, não para dados de um aluno.',
    parameters: {
      type: 'object',
      properties: {
        pergunta: { type: 'string', description: 'A pergunta ou o tema, em poucas palavras.' },
      },
      required: ['pergunta'],
      additionalProperties: false,
    },
    assistants: ['general', 'institutional'],
    allowed: () => true,
    async run(_user, args) {
      const pergunta = String(args.pergunta || '').slice(0, 300);
      if (!pergunta.trim()) return { erro: 'pedido_invalido', mensagem: 'Indique o tema a pesquisar.' };
      return knowledge.toToolResult(pergunta);
    },
  },
  {
    name: 'consultar_registos',
    description: 'Conta ou lista registos do colégio com filtros simples (sem SQL). Entidades: alunos (matriculados), matriculas, turmas, professores (com as disciplinas e turmas que dão; filtra por disciplina para saber quem dá Física, por exemplo), disciplinas, inscricoes. Listas até 50 linhas, só com dados académicos básicos.',
    parameters: {
      type: 'object',
      properties: {
        entidade: { type: 'string', enum: Object.keys(ENTITIES) },
        operacao: { type: 'string', enum: ['contar', 'listar'] },
        filtros: {
          type: 'object',
          description: 'Opcional. Só os filtros que fazem sentido para a entidade.',
          properties: {
            classe: { type: 'integer', description: 'Classe, de 1 a 13.' },
            curso: { type: 'string' },
            turma: { type: 'string' },
            disciplina: { type: 'string' },
            ano_letivo: { type: 'integer' },
            estado: { type: 'string', description: 'Ex.: ativa, pendente, aprovada, rejeitada.' },
            sexo: { type: 'string', enum: ['M', 'F'], description: 'Só para alunos: M ou F (o campo registado; nunca deduzir pelo nome).' },
          },
          additionalProperties: false,
        },
      },
      required: ['entidade', 'operacao'],
      additionalProperties: false,
    },
    // O administrador usa-a no Geral e no Institucional (ex.: "quem são os
    // professores de Física?"); os restantes perfis não têm acesso global.
    assistants: ['general', 'institutional'],
    allowed: (user) => user.role === 'admin',
    async run(user, args = {}) {
      const operacao = args.operacao === 'listar' ? 'listar' : 'contar';
      const filtros = await resolveLikeFilters(args.filtros || {});
      const { sql, params, applied } = buildQuery(args.entidade, operacao, filtros);
      const [rows] = await db.query(sql, params);
      if (operacao === 'contar') {
        return { entidade: args.entidade, filtros: applied, total: Number(rows[0]?.total) || 0 };
      }
      return {
        entidade: args.entidade,
        filtros: applied,
        linhas: rows,
        mostradas: rows.length,
        limite: LIST_LIMIT,
      };
    },
  },
];

const TOOLS_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

/** Ferramentas que este utilizador pode usar neste assistente. */
function toolsFor(user, assistant) {
  if (!user) return [];
  return TOOLS.filter((tool) => tool.assistants.includes(assistant) && tool.allowed(user));
}

/** Definições no formato da Responses API. */
// ---------------------------------------------------------------------------
// alunos_em_risco: as turmas visíveis vêm de listar_turmas (mesmas permissões
// do ecrã); as médias usam as regras de academicoRules.
// ---------------------------------------------------------------------------

const MAX_TURMAS_RISCO = 20;
const MAX_ALUNOS_POR_TURMA = 12;

/** Horário de uma turma (pelo nome) ou do próprio professor. */
async function horarioStaff(user, turmaTexto) {
  const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const [turmas] = await db.query('SELECT id, nome FROM turmas WHERE ativo = 1');
  const pedido = norm(turmaTexto);
  const turma = pedido
    ? [...turmas].sort((a, b) => String(b.nome).length - String(a.nome).length).find((t) => pedido.includes(norm(t.nome)))
    : null;
  if (pedido && !turma && user.role !== 'professor') {
    return { erro: 'turma_nao_encontrada', mensagem: 'Indique o nome da turma, por exemplo «7.ª A».', turmas: turmas.map((t) => t.nome) };
  }
  const params = [];
  let where;
  if (turma) {
    where = 'h.turma_id = ?';
    params.push(turma.id);
  } else {
    where = 'EXISTS (SELECT 1 FROM turma_professores tp WHERE tp.turma_id = h.turma_id AND tp.disciplina_id = h.disciplina_id AND tp.professor_id = ?)';
    params.push(user.id);
  }
  const [rows] = await db.query(
    `SELECT h.dia_semana, h.hora_inicio, h.hora_fim, h.sala, d.nome AS disciplina, t.nome AS turma,
            (SELECT MIN(u.nome) FROM turma_professores tp2 INNER JOIN usuarios u ON u.id = tp2.professor_id
              WHERE tp2.turma_id = h.turma_id AND tp2.disciplina_id = h.disciplina_id) AS professor
     FROM horarios h
     INNER JOIN disciplinas d ON d.id = h.disciplina_id
     INNER JOIN turmas t ON t.id = h.turma_id AND t.ativo = 1
     WHERE ${where}
     ORDER BY FIELD(h.dia_semana, 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'), h.hora_inicio`,
    params
  );
  return {
    ambito: turma ? `turma ${turma.nome}` : 'o seu horário',
    aulas: rows.map((h) => ({
      dia: h.dia_semana,
      inicio: String(h.hora_inicio || '').slice(0, 5),
      fim: String(h.hora_fim || '').slice(0, 5),
      disciplina: h.disciplina,
      turma: h.turma,
      sala: h.sala || null,
      professor: h.professor || null,
    })),
  };
}

/** Notas de um aluno pelo nome, dentro do que o utilizador pode ver. */
async function notasDoAluno(user, nomeTexto) {
  const palavras = (t) => fold(t).replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((p) => p.length >= 3);
  const pedido = new Set(palavras(nomeTexto));
  if (!pedido.size) return { erro: 'argumentos_invalidos', mensagem: 'Indique o nome do aluno.' };
  const acesso = await TOOLS.find((t) => t.name === 'listar_turmas').run(user);
  const turmas = acesso.turmas || [];
  if (!turmas.length) return { erro: 'sem_permissao', mensagem: 'Não tem turmas atribuídas.' };
  const turmaIds = [...new Set(turmas.map((t) => Number(t.turma_id)))];
  // Professor sem coordenação: só as disciplinas que lecciona.
  const soDisciplinas = user.role === 'professor' && !rules.temEscopoCoordenacao(user)
    ? new Set(turmas.map((t) => `${t.turma_id}|${t.disciplina_id}`)) : null;
  const [alunos] = await db.query(
    `SELECT m.id AS matricula_id, a.nome AS aluno, t.id AS turma_id, t.nome AS turma, t.serie_classe AS classe
     FROM matriculas m
     JOIN alunos a ON a.id = m.aluno_id
     JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
     WHERE m.status = 'ativa' AND t.id IN (?)`,
    [turmaIds]
  );
  const pontuados = alunos.map((a) => {
    const nome = palavras(a.aluno);
    return { ...a, acertos: nome.filter((p) => pedido.has(p)).length, total: nome.length };
  }).filter((a) => a.acertos >= Math.min(2, a.total)).sort((x, y) => y.acertos - x.acertos);
  // Primeiro, quem tem o nome todo na pergunta; só depois os parecidos.
  const exactos = pontuados.filter((a) => a.acertos === a.total);
  const melhor = exactos.length ? exactos : pontuados.filter((a) => a.acertos === (pontuados[0] || {}).acertos);
  if (!exactos.length) {
    return {
      erro: 'nao_encontrado',
      mensagem: 'Não encontrei esse aluno nas turmas a que tem acesso.' +
        (melhor.length ? ` Nomes parecidos: ${melhor.slice(0, 4).map((a) => `${a.aluno} (${a.turma})`).join('; ')}.` : ''),
    };
  }
  if (melhor.length > 1) {
    return { erro: 'ambiguo', mensagem: 'Há mais de um aluno com esse nome.', alunos: melhor.slice(0, 5).map((a) => `${a.aluno} (${a.turma})`) };
  }
  const al = melhor[0];
  const [rows] = await db.query(
    `SELECT n.disciplina_id, d.nome AS disciplina, n.periodo, n.nota
     FROM notas n JOIN disciplinas d ON d.id = n.disciplina_id
     WHERE n.matricula_id = ?`,
    [al.matricula_id]
  );
  const { max } = rules.limitesNota(al.classe);
  const minimo = max / 2;
  const porDisc = new Map();
  for (const r of rows) {
    if (soDisciplinas && !soDisciplinas.has(`${al.turma_id}|${r.disciplina_id}`)) continue;
    const per = rules.normalizarPeriodoKey(r.periodo);
    if (!rules.PERIODOS_VALIDOS.includes(per)) continue;
    if (!porDisc.has(r.disciplina)) porDisc.set(r.disciplina, {});
    porDisc.get(r.disciplina)[per] = Number(r.nota);
  }
  const disciplinas = [...porDisc.entries()].map(([disciplina, p]) => {
    const tri = [1, 2, 3].map((t) => (p[`${t}PP`] != null && p[`${t}PT`] != null ? Math.round(((p[`${t}PP`] + p[`${t}PT`]) / 2) * 10) / 10 : null));
    const actual = rules.mediaPeriodos(p);
    return {
      disciplina,
      trimestres: { 1: tri[0], 2: tri[1], 3: tri[2] },
      media_actual: actual == null ? null : Number(actual),
      negativa: actual != null && Number(actual) < minimo,
    };
  }).sort((a, b) => a.disciplina.localeCompare(b.disciplina, 'pt'));
  return {
    aluno: al.aluno,
    turma: al.turma,
    escala: `0 a ${max}`,
    minimo,
    disciplinas,
    negativas: disciplinas.filter((d) => d.negativa).map((d) => d.disciplina),
  };
}

async function alunosEmRisco(user, turmaId = null) {
  const listar = TOOLS_BY_NAME.get('listar_turmas');
  const visiveis = await listar.run(user, {});
  if (visiveis.erro) return visiveis;
  let entradas = visiveis.turmas || [];
  if (turmaId) entradas = entradas.filter((t) => Number(t.turma_id) === turmaId);
  if (!entradas.length) {
    return turmaId
      ? denied('Não tem acesso a esta turma.')
      : { turmas: [], mensagem: 'Não há turmas atribuídas a este utilizador.' };
  }

  // Professor: só os pares turma+disciplina que lecciona.
  const pares = entradas.filter((t) => t.disciplina_id);
  const turmaIds = [...new Set(entradas.map((t) => Number(t.turma_id)))].slice(0, MAX_TURMAS_RISCO);
  const params = [turmaIds];
  let filtroDisciplina = '';
  if (pares.length) {
    filtroDisciplina = `AND (${pares.map(() => '(m.turma_id = ? AND tp.disciplina_id = ?)').join(' OR ')})`;
    pares.forEach((p) => params.push(Number(p.turma_id), Number(p.disciplina_id)));
  }

  const [rows] = await db.query(
    `SELECT t.id AS turma_id, t.nome AS turma, t.serie_classe AS classe,
            m.id AS matricula_id, a.nome AS aluno,
            d.id AS disciplina_id, d.nome AS disciplina, d.disciplina_chave,
            up.nome AS professor,
            n.periodo, n.nota
     FROM turmas t
     JOIN matriculas m ON m.turma_id = t.id AND m.status = 'ativa'
     JOIN alunos a ON a.id = m.aluno_id
     JOIN turma_professores tp ON tp.turma_id = t.id
     JOIN disciplinas d ON d.id = tp.disciplina_id
     LEFT JOIN usuarios up ON up.id = tp.professor_id
     LEFT JOIN notas n ON n.matricula_id = m.id AND n.disciplina_id = d.id
     WHERE t.id IN (?) ${filtroDisciplina}
     ORDER BY t.serie_classe, t.nome, a.nome, d.nome`,
    params
  );

  // Até onde a turma já avançou (o período mais adiantado com notas em
  // qualquer disciplina). Só os períodos até aí estão em atraso — a mesma
  // regra do painel da direcção; o período em curso não conta como atraso.
  const [progRows] = await db.query(
    `SELECT m.turma_id, n.periodo
     FROM notas n
     JOIN matriculas m ON m.id = n.matricula_id AND m.status = 'ativa'
     WHERE m.turma_id IN (?)
     GROUP BY m.turma_id, n.periodo`,
    [turmaIds]
  );
  const progresso = new Map();
  for (const r of progRows || []) {
    const idx = rules.PERIODOS_VALIDOS.indexOf(rules.normalizarPeriodoKey(r.periodo));
    if (idx >= 0) progresso.set(Number(r.turma_id), Math.max(progresso.get(Number(r.turma_id)) ?? -1, idx));
  }

  const turmas = new Map();
  for (const r of rows) {
    if (!turmas.has(r.turma_id)) {
      turmas.set(r.turma_id, { turma_id: r.turma_id, turma: r.turma, classe: r.classe, alunos: new Map(), porLancar: new Map(), professores: new Map() });
    }
    const t = turmas.get(r.turma_id);
    const key = `${r.matricula_id}`;
    if (!t.alunos.has(key)) t.alunos.set(key, { aluno: r.aluno, disciplinas: new Map() });
    const al = t.alunos.get(key);
    if (!al.disciplinas.has(r.disciplina)) al.disciplinas.set(r.disciplina, {});
    if (r.professor) t.professores.set(r.disciplina, r.professor);
    if (Number(r.disciplina_chave) === 1) t.chave = (t.chave || new Set()).add(r.disciplina);
    if (r.periodo) al.disciplinas.get(r.disciplina)[rules.normalizarPeriodoKey(r.periodo)] = r.nota;
  }

  const resultado = [];
  for (const t of turmas.values()) {
    const { max } = rules.limitesNota(t.classe);
    const minimo = max / 2;
    const margem = max * 0.1;
    const negativos = [];
    let atencao = 0;
    const porDisciplina = new Map();
    // Projecção "se o ano terminasse hoje" (regra do sistema). Só faz sentido
    // quando se vêem todas as disciplinas da turma (não no âmbito do professor).
    const projecao = pares.length ? null : { sem_negativas: 0, recurso: 0, sem_recurso: 0 };
    for (const al of t.alunos.values()) {
      const negs = [];
      const situacoes = [];
      let perto = false;
      for (const [disciplina, periodos] of al.disciplinas) {
        const ate = progresso.get(Number(t.turma_id)) ?? -1;
        const trimestresEmFalta = new Set();
        rules.PERIODOS_VALIDOS.slice(0, ate + 1).forEach((per) => {
          if (periodos[per] === undefined || periodos[per] === null) trimestresEmFalta.add(Number(per[0]));
        });
        for (const tri of trimestresEmFalta) {
          const k = `${disciplina} (${tri}.º trimestre)`;
          t.porLancar.set(k, (t.porLancar.get(k) || 0) + 1);
        }
        const media = rules.mediaPeriodos(periodos);
        if (media === null) continue;
        const v = Number(media);
        situacoes.push({ nome: disciplina, disciplina_chave: t.chave ? t.chave.has(disciplina) : false, situacao: v < minimo ? 'reprovado' : 'aprovado' });
        if (v < minimo) {
          negs.push({ disciplina, media: v });
          porDisciplina.set(disciplina, (porDisciplina.get(disciplina) || 0) + 1);
        } else if (v < minimo + margem) perto = true;
      }
      let resultadoHoje = null;
      if (projecao && situacoes.length) {
        resultadoHoje = rules.situacaoFinalAluno(situacoes, t.classe).resultado;
        if (resultadoHoje === 'aprovado') projecao.sem_negativas += 1;
        else if (resultadoHoje === 'recurso') projecao.recurso += 1;
        else if (resultadoHoje === 'reprovado') projecao.sem_recurso += 1;
      }
      if (negs.length) {
        negativos.push({
          aluno: al.aluno,
          negativas: negs.sort((a, b) => a.media - b.media),
          ...(resultadoHoje ? { se_terminasse_hoje: resultadoHoje === 'recurso' ? 'recurso' : 'sem direito a recurso' } : {}),
        });
      } else if (perto) atencao += 1;
    }
    negativos.sort((a, b) => b.negativas.length - a.negativas.length);
    resultado.push({
      turma_id: Number(t.turma_id),
      turma: t.turma,
      classe: t.classe,
      escala_maxima: max,
      minimo,
      alunos_total: t.alunos.size,
      alunos_com_negativas: negativos.length,
      alunos_perto_do_minimo: atencao,
      lista: negativos.slice(0, MAX_ALUNOS_POR_TURMA),
      provas_por_lancar: [...t.porLancar.entries()].map(([disciplina, alunos]) => {
        const professor = t.professores.get(disciplina.replace(/ \(\d\.º trimestre\)$/, ''));
        return professor ? { disciplina, alunos, professor } : { disciplina, alunos };
      }).slice(0, 10),
      negativas_por_disciplina: [...porDisciplina.entries()]
        .map(([disciplina, alunos]) => ({ disciplina, alunos }))
        .sort((a, b) => b.alunos - a.alunos),
      ...(projecao ? { se_terminasse_hoje: projecao } : {}),
    });
  }
  return {
    ambito: pares.length ? 'as suas disciplinas' : 'as turmas a que tem acesso',
    nota: 'Médias com as notas lançadas até agora; o ano lectivo ainda não terminou. «se_terminasse_hoje» aplica a regra de recurso do sistema às médias actuais: é uma projecção, não o resultado final.',
    turmas: resultado,
  };
}

// ---------------------------------------------------------------------------
// Faltas e educandos (só os alunos ligados à conta autenticada)
// ---------------------------------------------------------------------------

// Regulamento (DE 106/26, art. 23.º): faltas injustificadas por trimestre que
// levam à retenção, conforme os tempos semanais da disciplina.
function limiteFaltas(aulasPorSemana) {
  if (aulasPorSemana <= 1) return 3;
  if (aulasPorSemana === 2) return 4;
  return 5;
}

async function matriculaActiva(alunoId) {
  const [rows] = await db.query(
    `SELECT m.id, m.turma_id, t.nome AS turma, t.serie_classe AS classe
     FROM matriculas m JOIN turmas t ON t.id = m.turma_id
     WHERE m.aluno_id = ? AND m.status = 'ativa'
     ORDER BY m.ano_letivo DESC LIMIT 1`,
    [alunoId]
  );
  return rows[0] || null;
}

async function faltasDoAluno(alunoId) {
  const m = await matriculaActiva(alunoId);
  if (!m) return { disciplinas: [], mensagem: 'Sem matrícula activa.' };
  const [faltas] = await db.query(
    `SELECT d.nome AS disciplina, COUNT(*) AS total,
            SUM(CASE WHEN f.justificativa IS NOT NULL AND f.justificativa <> '' THEN 1 ELSE 0 END) AS justificadas
     FROM faltas f JOIN disciplinas d ON d.id = f.disciplina_id
     WHERE f.matricula_id = ?
     GROUP BY d.id, d.nome`,
    [m.id]
  );
  const [aulas] = await db.query(
    `SELECT d.nome AS disciplina, COUNT(*) AS aulas
     FROM horarios h JOIN disciplinas d ON d.id = h.disciplina_id
     WHERE h.turma_id = ? GROUP BY d.id, d.nome`,
    [m.turma_id]
  );
  const porSemana = new Map(aulas.map((a) => [a.disciplina, Number(a.aulas) || 0]));
  const disciplinas = faltas.map((f) => {
    const total = Number(f.total) || 0;
    const justificadas = Number(f.justificadas) || 0;
    const injustificadas = total - justificadas;
    const semana = porSemana.get(f.disciplina) || 0;
    const limite = limiteFaltas(semana);
    return {
      disciplina: f.disciplina,
      total,
      justificadas,
      injustificadas,
      aulas_por_semana: semana || null,
      limite_por_trimestre: limite,
      situacao: injustificadas >= limite ? 'atingiu o limite' : injustificadas >= limite - 1 ? 'perto do limite' : 'dentro do limite',
    };
  }).sort((a, b) => b.injustificadas - a.injustificadas);
  return {
    turma: m.turma,
    disciplinas,
    nota: 'O limite do regulamento conta faltas injustificadas por trimestre; o sistema não guarda as datas dos trimestres, por isso compara o total do ano com esse limite.',
  };
}

async function educandosDaConta(usuarioId) {
  const [alunos] = await db.query('SELECT id, nome FROM alunos WHERE usuario_id = ? ORDER BY nome LIMIT 10', [usuarioId]);
  const lista = [];
  for (const a of alunos) {
    const m = await matriculaActiva(a.id);
    if (!m) {
      lista.push({ aluno: a.nome, turma: null, situacao: 'sem matrícula activa' });
      continue;
    }
    const [notas] = await db.query(
      `SELECT d.nome AS disciplina, n.periodo, n.nota
       FROM notas n JOIN disciplinas d ON d.id = n.disciplina_id
       WHERE n.matricula_id = ?`,
      [m.id]
    );
    const porDisc = new Map();
    for (const n of notas) {
      if (!porDisc.has(n.disciplina)) porDisc.set(n.disciplina, {});
      porDisc.get(n.disciplina)[rules.normalizarPeriodoKey(n.periodo)] = n.nota;
    }
    const { max } = rules.limitesNota(m.classe);
    const medias = [...porDisc.entries()]
      .map(([disciplina, periodos]) => ({ disciplina, media: rules.mediaPeriodos(periodos) }))
      .filter((d) => d.media !== null)
      .map((d) => ({ ...d, media: Number(d.media) }));
    const negativas = medias.filter((d) => d.media < max / 2).sort((x, y) => x.media - y.media);
    const faltas = await faltasDoAluno(a.id);
    lista.push({
      aluno: a.nome,
      turma: m.turma,
      classe: m.classe,
      escala_maxima: max,
      media_geral: medias.length ? Math.round((medias.reduce((t, d) => t + d.media, 0) / medias.length) * 10) / 10 : null,
      negativas,
      faltas_total: faltas.disciplinas.reduce((t, d) => t + d.total, 0),
      faltas_injustificadas: faltas.disciplinas.reduce((t, d) => t + d.injustificadas, 0),
      faltas_no_limite: faltas.disciplinas.filter((d) => d.situacao === 'atingiu o limite').map((d) => d.disciplina),
    });
  }
  return lista;
}

function definitionsFor(user, assistant) {
  return toolsFor(user, assistant).map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  }));
}

function truncate(result) {
  const text = JSON.stringify(result);
  if (text.length <= MAX_RESULT_CHARS) return text;
  return JSON.stringify({
    aviso: 'Resultado demasiado grande; foi cortado. Pede um filtro mais específico.',
    parcial: text.slice(0, MAX_RESULT_CHARS - 200),
  });
}

/**
 * Executa uma ferramenta pedida pelo modelo. Volta a verificar permissões
 * (o modelo pode pedir uma ferramenta que não lhe foi oferecida) e nunca
 * lança: devolve sempre um objecto que o modelo consegue explicar.
 */
async function executeTool(user, assistant, name, rawArgs) {
  const tool = TOOLS_BY_NAME.get(name);
  if (!tool || !tool.assistants.includes(assistant)) {
    return { erro: 'ferramenta_desconhecida', mensagem: `A ferramenta ${name} não está disponível.` };
  }
  if (!user || !tool.allowed(user)) {
    return denied('Esta informação não está disponível para o seu perfil.');
  }
  let args = rawArgs;
  if (typeof rawArgs === 'string') {
    try {
      args = rawArgs.trim() ? JSON.parse(rawArgs) : {};
    } catch (_) {
      return { erro: 'argumentos_invalidos', mensagem: 'Os parâmetros não vieram num formato válido.' };
    }
  }
  try {
    return await tool.run(user, args || {});
  } catch (error) {
    if (error.toolInput) return { erro: 'argumentos_invalidos', mensagem: error.message };
    console.error(`[AI tools] ${name} falhou:`, error.code || error.message);
    return { erro: 'indisponivel', mensagem: 'Não foi possível obter esta informação agora.' };
  }
}

module.exports = {
  matchStoredName,
  TOOLS,
  faltasDoAluno,
  educandosDaConta,
  limiteFaltas,
  alunosEmRisco,
  horarioStaff,
  notasDoAluno,
  REGRAS_AVALIACAO,
  ENTITIES,
  LIST_LIMIT,
  MAX_RESULT_CHARS,
  callHandler,
  buildQuery,
  toolsFor,
  definitionsFor,
  executeTool,
  truncate,
};

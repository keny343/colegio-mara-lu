/**
 * Catálogo de indicadores BI com SQL determinístico (somente leitura).
 * A IA interpreta resultados; não inventa valores.
 */
const analyticsDb = require('../../config/analyticsDatabase');
const institutional = require('./ai.metrics.institutional');
const extra = require('./ai.metrics.extra');
const composite = require('./ai.metrics.composite');
const annual = require('./ai.metrics.annual');
const advanced = require('./ai.metrics.advanced');

const QUERY_TIMEOUT_MS = 10000;

/**
 * Resultado trimestral por aluno/disciplina: só é completo com parcial e trimestral.
 * Pré-escolar–6.ª: 0–10 (aprovação >=5); 7.ª–13.ª: 0–20 (aprovação >=10).
 */
/**
 * Resultados aluno × disciplina × trimestre (fonte única das taxas e médias).
 *
 * - Só matrículas activas em turmas activas (alunos transferidos ou turmas
 *   desactivadas não entram).
 * - Parte do currículo da turma (as disciplinas atribuídas aos professores
 *   ou, sem atribuições, as do curso e classe), não só das notas: uma
 *   disciplina sem nenhuma nota aparece como incompleta.
 * - Só trimestres que a turma já começou (com alguma nota lançada), para o
 *   trimestre seguinte não contar como "incompleto" antes de começar.
 * - O professor é o da atribuição real (turma_professores) para essa turma e
 *   disciplina; se houver mais de um, o resultado não é atribuído a ninguém.
 * - Notas fora da escala da classe (0–10 até à 6.ª, 0–20 depois) são
 *   ignoradas e contadas à parte.
 */
async function loadTrimestreOutcomes() {
  const [rows] = await analyticsDb.query({
    sql: `SELECT
            m.id AS matricula_id, m.aluno_id,
            t.id AS turma_id, t.nome AS turma, t.serie_classe AS classe,
            d.disciplina_id, d.disciplina_nome AS disciplina,
            tri.trimestre,
            MAX(CASE WHEN n.periodo IN ('1PP', '2PP', '3PP') THEN n.nota END) AS nota_parcial,
            MAX(CASE WHEN n.periodo IN ('1PT', '2PT', '3PT') THEN n.nota END) AS nota_trimestral,
            MAX(atr.professor_id) AS professor_atribuido_id,
            MAX(atr.professor_nome) AS professor_atribuido_nome,
            COUNT(n.id) AS lancamentos_registados
          FROM matriculas m
          INNER JOIN turmas t ON t.id = m.turma_id
          INNER JOIN (
            -- Currículo da turma (sem subconsultas no ON, por causa do TiDB).
            SELECT tp.turma_id, d.id AS disciplina_id, d.nome AS disciplina_nome
            FROM turma_professores tp
            INNER JOIN disciplinas d ON d.id = tp.disciplina_id AND d.ativo = 1
            GROUP BY tp.turma_id, d.id, d.nome
            UNION
            SELECT t2.id AS turma_id, d.id AS disciplina_id, d.nome AS disciplina_nome
            FROM turmas t2
            INNER JOIN disciplinas d ON d.ativo = 1 AND (d.curso_id = t2.curso_id OR d.curso_id IS NULL)
            WHERE NOT EXISTS (SELECT 1 FROM turma_professores tp0 WHERE tp0.turma_id = t2.id)
              AND (NOT EXISTS (SELECT 1 FROM disciplina_classes dc0 WHERE dc0.disciplina_id = d.id)
                   OR EXISTS (SELECT 1 FROM disciplina_classes dc WHERE dc.disciplina_id = d.id AND dc.serie_classe = t2.serie_classe))
          ) d ON d.turma_id = t.id
          INNER JOIN (SELECT 1 AS trimestre UNION ALL SELECT 2 UNION ALL SELECT 3) tri ON 1 = 1
          INNER JOIN (
            -- Trimestres que a turma já começou (algum lançamento nesse trimestre).
            SELECT mx.turma_id,
                   MAX(CASE WHEN nx.periodo IN ('3PP', '3PT') THEN 3
                            WHEN nx.periodo IN ('2PP', '2PT') THEN 2
                            WHEN nx.periodo IN ('1PP', '1PT') THEN 1 END) AS progresso
            FROM notas nx
            INNER JOIN matriculas mx ON mx.id = nx.matricula_id AND mx.status = 'ativa'
            GROUP BY mx.turma_id
          ) prog ON prog.turma_id = t.id AND tri.trimestre <= prog.progresso
          LEFT JOIN (
            -- Atribuição real: um único professor para a turma e disciplina.
            SELECT tp.turma_id, tp.disciplina_id, MIN(tp.professor_id) AS professor_id, MIN(u.nome) AS professor_nome
            FROM turma_professores tp
            INNER JOIN usuarios u ON u.id = tp.professor_id
            GROUP BY tp.turma_id, tp.disciplina_id
            HAVING COUNT(DISTINCT tp.professor_id) = 1
          ) atr ON atr.turma_id = t.id AND atr.disciplina_id = d.disciplina_id
          LEFT JOIN notas n
            ON n.matricula_id = m.id
            AND n.disciplina_id = d.disciplina_id
            AND n.periodo IN ('1PP', '1PT', '2PP', '2PT', '3PP', '3PT')
            AND LEFT(n.periodo, 1) = CAST(tri.trimestre AS CHAR)
          WHERE m.status = 'ativa'
            AND t.ativo = 1
            AND t.serie_classe BETWEEN 0 AND 13
          GROUP BY m.id, m.aluno_id, t.id, t.nome, t.serie_classe,
                   d.disciplina_id, d.disciplina_nome, tri.trimestre
          ORDER BY t.serie_classe, t.nome, d.disciplina_nome, tri.trimestre`,
    timeout: QUERY_TIMEOUT_MS,
  });
  let foraDaEscala = 0;
  const outcomes = rows.map((row) => {
    const classe = Number(row.classe);
    const escalaMaxima = classe <= 6 ? 10 : 20;
    const valida = (value) => {
      if (value == null) return null;
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || n > escalaMaxima) { foraDaEscala += 1; return null; }
      return n;
    };
    const notaParcial = valida(row.nota_parcial);
    const notaTrimestral = valida(row.nota_trimestral);
    const completo = notaParcial != null && notaTrimestral != null;
    const media = completo ? Number(((notaParcial + notaTrimestral) / 2).toFixed(1)) : null;
    const minimo = escalaMaxima === 10 ? 5 : 10;
    let professorId = null;
    let professorNome = null;
    if (Object.prototype.hasOwnProperty.call(row, 'professor_atribuido_id')) {
      professorId = row.professor_atribuido_id == null ? null : Number(row.professor_atribuido_id);
      professorNome = professorId == null ? null : row.professor_atribuido_nome || null;
    } else {
      // Formato antigo (quem lançou as duas provas), mantido só por compatibilidade.
      const pp = row.professor_parcial_id == null ? null : Number(row.professor_parcial_id);
      const pt = row.professor_trimestral_id == null ? null : Number(row.professor_trimestral_id);
      professorId = pp != null && pp === pt ? pp : null;
      professorNome = professorId != null && row.professor_parcial_nome === row.professor_trimestral_nome
        ? row.professor_parcial_nome : null;
    }
    return {
      ...row, classe, trimestre: Number(row.trimestre),
      nota_parcial: notaParcial, nota_trimestral: notaTrimestral,
      media_trimestral: media,
      media_percentual: media == null ? null : Math.round((media / escalaMaxima) * 10000) / 100,
      escala_maxima: escalaMaxima, completo,
      situacao: !completo ? 'incompleto' : (media >= minimo ? 'aprovado' : 'reprovado'),
      professor_id: professorId,
      professor_nome: professorNome,
    };
  });
  outcomes.notasForaDaEscala = foraDaEscala;
  return outcomes;
}

function percentagem(parte, total) {
  return total > 0 ? Math.round((parte / total) * 1000) / 10 : null;
}

/**
 * Matriz de avaliação: começa nas matrículas activas e cruza o currículo
 * configurado com as notas. Assim, uma disciplina sem qualquer lançamento
 * também aparece como incompleta (não desaparece da análise).
 *
 * O currículo de cada turma são as disciplinas atribuídas aos professores
 * dessa turma (as mesmas que aparecem na pauta). Sem atribuições, é inferido
 * das disciplinas activas, das classes e do curso; turmas sem atribuições e
 * sem curso não têm currículo verificável e são excluídas das taxas.
 */
async function loadStudentAcademicMatrix() {
  const [rows] = await analyticsDb.query({
    sql: `SELECT
            m.id AS matricula_id,
            m.aluno_id,
            a.nome AS aluno,
            t.id AS turma_id,
            t.nome AS turma,
            t.serie_classe AS classe,
            t.curso_id,
            c.nome AS curso,
            tpa.turma_id IS NOT NULL AS tem_atribuicoes,
            d.disciplina_id,
            d.disciplina_nome AS disciplina,
            MAX(CASE WHEN n.periodo = '1PP' THEN n.nota END) AS nota_1pp,
            MAX(CASE WHEN n.periodo = '1PT' THEN n.nota END) AS nota_1pt,
            MAX(CASE WHEN n.periodo = '2PP' THEN n.nota END) AS nota_2pp,
            MAX(CASE WHEN n.periodo = '2PT' THEN n.nota END) AS nota_2pt,
            MAX(CASE WHEN n.periodo = '3PP' THEN n.nota END) AS nota_3pp,
            MAX(CASE WHEN n.periodo = '3PT' THEN n.nota END) AS nota_3pt
          FROM matriculas m
          INNER JOIN alunos a ON a.id = m.aluno_id
          INNER JOIN turmas t ON t.id = m.turma_id
          LEFT JOIN cursos c ON c.id = t.curso_id
          LEFT JOIN (SELECT DISTINCT turma_id FROM turma_professores) tpa ON tpa.turma_id = t.id
          LEFT JOIN (
            -- Currículo da turma. O TiDB não aceita subconsultas na condição ON,
            -- por isso as regras vão numa tabela derivada (subconsultas no WHERE).
            SELECT tp.turma_id, d.id AS disciplina_id, d.nome AS disciplina_nome
            FROM turma_professores tp
            INNER JOIN disciplinas d ON d.id = tp.disciplina_id AND d.ativo = 1
            GROUP BY tp.turma_id, d.id, d.nome
            UNION
            SELECT t2.id AS turma_id, d.id AS disciplina_id, d.nome AS disciplina_nome
            FROM turmas t2
            INNER JOIN disciplinas d ON d.ativo = 1 AND (d.curso_id = t2.curso_id OR d.curso_id IS NULL)
            WHERE NOT EXISTS (SELECT 1 FROM turma_professores tp0 WHERE tp0.turma_id = t2.id)
              AND (NOT EXISTS (SELECT 1 FROM disciplina_classes dc0 WHERE dc0.disciplina_id = d.id)
                   OR EXISTS (SELECT 1 FROM disciplina_classes dc WHERE dc.disciplina_id = d.id AND dc.serie_classe = t2.serie_classe))
          ) d ON d.turma_id = t.id
          LEFT JOIN notas n
            ON n.matricula_id = m.id
            AND n.disciplina_id = d.disciplina_id
            AND n.periodo IN ('1PP', '1PT', '2PP', '2PT', '3PP', '3PT')
          WHERE m.status = 'ativa'
            AND t.ativo = 1
            AND t.serie_classe BETWEEN 0 AND 13
          GROUP BY m.id, m.aluno_id, a.nome, t.id, t.nome, t.serie_classe,
                   t.curso_id, c.nome, tpa.turma_id, d.disciplina_id, d.disciplina_nome
          ORDER BY t.serie_classe, t.nome, a.nome, d.disciplina_nome`,
    timeout: QUERY_TIMEOUT_MS,
  });

  const students = new Map();
  for (const row of rows) {
    const key = Number(row.matricula_id);
    if (!students.has(key)) {
      students.set(key, {
        matricula_id: key,
        aluno_id: Number(row.aluno_id),
        aluno: row.aluno || `Aluno #${row.aluno_id}`,
        turma_id: Number(row.turma_id),
        turma: row.turma,
        classe: Number(row.classe),
        curso_id: row.curso_id == null ? null : Number(row.curso_id),
        curso: row.curso || null,
        disciplinas: [],
        // Verificável quando a turma tem disciplinas atribuídas (as mesmas da
        // pauta) ou, sem atribuições, quando tem curso para inferir o currículo.
        curriculo_verificavel: row.curso_id != null || Number(row.tem_atribuicoes) === 1,
      });
    }
    const student = students.get(key);
    if (row.disciplina_id == null) {
      student.curriculo_verificavel = false;
      continue;
    }
    // Notas fora da escala da classe não entram nos cálculos.
    const escala = student.classe <= 6 ? 10 : 20;
    const grade = (value) => {
      if (value == null) return null;
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 && n <= escala ? n : null;
    };
    student.disciplinas.push({
      disciplina_id: Number(row.disciplina_id),
      disciplina: row.disciplina,
      notas: {
        1: { parcial: grade(row.nota_1pp), trimestral: grade(row.nota_1pt) },
        2: { parcial: grade(row.nota_2pp), trimestral: grade(row.nota_2pt) },
        3: { parcial: grade(row.nota_3pp), trimestral: grade(row.nota_3pt) },
      },
    });
  }
  return [...students.values()];
}

/** Decide se a pergunta pede um trimestre isolado ou um período acumulado. */

function extractClassNumber(question = '') {
  const normalized = normalizeQuestion(question);
  if (/pre escolar|jardim/.test(normalized)) return 0;

  const numeric = normalized.match(/\b(\d{1,2})\s*(?:a|o)?\s*classe\b/) ||
    normalized.match(/\bclasse\s*(\d{1,2})\b/) ||
    normalized.match(/\b(\d{1,2})\s*(?:a|o)?\s*serie\b/);
  if (numeric) {
    const value = Number(numeric[1]);
    return value >= 0 && value <= 13 ? value : null;
  }

  const ordinals = [
    ['decima terceira', 13], ['decima segunda', 12], ['decima primeira', 11],
    ['primeira', 1], ['primeiro', 1], ['segunda', 2], ['segundo', 2],
    ['terceira', 3], ['terceiro', 3], ['quarta', 4], ['quarto', 4],
    ['quinta', 5], ['quinto', 5], ['sexta', 6], ['sexto', 6],
    ['setima', 7], ['setimo', 7], ['oitava', 8], ['oitavo', 8],
    ['nona', 9], ['nono', 9], ['decima', 10], ['decimo', 10],
  ];
  for (const [label, value] of ordinals) {
    if (normalized.includes(label + ' classe')) return value;
  }
  return null;
}

function selectAcademicPeriod(question = '') {
  const normalized = normalizeQuestion(question);
  if (/ate (?:ao |o )?(?:segundo|2(?:o|a)?) trimestre/.test(normalized)) {
    return {
      trimestres: [1, 2],
      tipo: 'turmas',
      periodo: 'Até ao 2.º trimestre',
    };
  }
  if (
    /ate (?:ao |o )?(?:terceiro|3(?:o|a)?) trimestre/.test(normalized) ||
    /\b(anual|anualmente|ano letivo|ano lectivo)\b/.test(normalized)
  ) {
    return {
      trimestres: [1, 2, 3],
      tipo: 'alunos',
      periodo: /ate (?:ao |o )?(?:terceiro|3(?:o|a)?) trimestre/.test(normalized)
        ? 'Até ao 3.º trimestre'
        : 'Ano lectivo',
    };
  }

  const named = normalized.match(/\b(primeiro|segundo|terceiro) trimestre\b/);
  const numeric = normalized.match(/\b([123])\s*(?:o|a)?\s+trimestre\b/);
  const single = named
    ? ({ primeiro: 1, segundo: 2, terceiro: 3 })[named[1]]
    : (numeric ? Number(numeric[1]) : null);
  if (single) {
    return {
      trimestres: [single],
      tipo: 'turmas',
      periodo: `${single}.º trimestre`,
    };
  }

  return { trimestres: [1, 2, 3], tipo: 'alunos', periodo: 'Ano lectivo' };
}

/**
 * Âmbito pedido na pergunta para os indicadores por resultado trimestral:
 * um trimestre ("no 2.º trimestre", "até ao 2.º trimestre") e/ou uma classe.
 * Sem âmbito, usa todos os trimestres e classes.
 */
function scopeOutcomes(outcomes, question = '', basePeriod = '') {
  const normalized = normalizeQuestion(question);
  const temTrimestre = /\btrimestre\b/.test(normalized);
  const sel = temTrimestre ? selectAcademicPeriod(question) : null;
  const classe = extractClassNumber(question);
  let filtrados = outcomes;
  const partes = [];
  if (sel && sel.trimestres.length < 3) {
    filtrados = filtrados.filter((o) => sel.trimestres.includes(Number(o.trimestre)));
    partes.push(sel.periodo);
  }
  if (classe !== null) {
    filtrados = filtrados.filter((o) => Number(o.classe) === classe);
    partes.push(`${classe}.ª classe`);
  }
  return { filtrados, periodo: partes.length ? `${partes.join(', ')} · ${basePeriod}` : basePeriod };
}

function arredondarMediaAcademica(valores) {
  return valores.length
    ? Number((valores.reduce((sum, value) => sum + value, 0) / valores.length).toFixed(1))
    : null;
}

function avaliarAlunoNoPeriodo(student, trimestres) {
  const minimo = student.classe <= 6 ? 5 : 10;
  const disciplinas = student.disciplinas.map((disciplina) => {
    const mediasTrimestrais = trimestres.map((trimestre) => {
      const notas = disciplina.notas[trimestre];
      if (notas.parcial == null || notas.trimestral == null) return null;
      // Igual à regra académica do sistema: média trimestral com 1 casa decimal.
      return Number(((notas.parcial + notas.trimestral) / 2).toFixed(1));
    });
    const completo = mediasTrimestrais.every((media) => media != null);
    const media = completo ? arredondarMediaAcademica(mediasTrimestrais) : null;
    return {
      disciplina: disciplina.disciplina,
      media,
      completo,
      situacao: !completo ? 'incompleto' : (media >= minimo ? 'positivo' : 'negativo'),
    };
  });

  const completo = student.curriculo_verificavel &&
    disciplinas.length > 0 &&
    disciplinas.every((disciplina) => disciplina.completo);
  const positivas = disciplinas.filter((disciplina) => disciplina.completo && disciplina.situacao === 'positivo').length;
  const negativas = disciplinas.filter((disciplina) => disciplina.completo && disciplina.situacao === 'negativo').length;
  const mediaFinal = completo
    ? arredondarMediaAcademica(disciplinas.map((disciplina) => disciplina.media))
    : null;

  return {
    ...student,
    disciplinas_avaliadas: disciplinas.length,
    disciplinas_positivas: positivas,
    disciplinas_negativas: negativas,
    disciplinas_incompletas: disciplinas.filter((disciplina) => !disciplina.completo).length,
    media_final: mediaFinal,
    completo,
    situacao: !student.curriculo_verificavel
      ? 'currículo não confirmado'
      : (!completo ? 'incompleto' : (negativas === 0 ? 'positivo' : 'negativo')),
  };
}

function construirResumoTurmas(alunos, periodo) {
  const groups = new Map();
  for (const student of alunos) {
    if (!groups.has(student.turma_id)) {
      groups.set(student.turma_id, {
        turma_id: student.turma_id,
        turma: student.turma,
        classe: student.classe,
        alunos_avaliaveis: 0,
        positivos: 0,
        negativos: 0,
        incompletos: 0,
        sem_curriculo: 0,
      });
    }
    const group = groups.get(student.turma_id);
    if (!student.curriculo_verificavel) {
      group.sem_curriculo += 1;
    } else if (!student.completo) {
      group.incompletos += 1;
    } else {
      group.alunos_avaliaveis += 1;
      if (student.situacao === 'positivo') group.positivos += 1;
      else group.negativos += 1;
    }
  }

  return [...groups.values()].map((group) => ({
    ...group,
    taxa_aprovacao: percentagem(group.positivos, group.alunos_avaliaveis),
    taxa_reprovacao: percentagem(group.negativos, group.alunos_avaliaveis),
    periodo,
  })).sort((a, b) => (b.taxa_aprovacao ?? -1) - (a.taxa_aprovacao ?? -1));
}


const BASE_METRICS = {
  total_alunos: {
    id: 'total_alunos',
    name: 'Total de alunos registados',
    description: 'Número de registos na tabela alunos (ficha de aluno).',
    formula: 'COUNT(*) FROM alunos',
    source: 'alunos',
    period: 'situação actual',
    chart: null,
    keywords: [/total\s+de\s+alunos/, /quantos\s+alunos/, /n[uú]mero\s+de\s+alunos/, /alunos\s+existem/, /alunos\s+regist/, /quantidade\s+de\s+estudantes/, /total\s+de\s+estudantes/, /quantos\s+estudantes/, /quantas\s+pessoas\s+estudam/, /contagem\s+de\s+alunos/, /universo\s+de\s+alunos/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: 'SELECT COUNT(*) AS total FROM alunos',
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: [{ label: 'Alunos registados', value: Number(rows[0]?.total) || 0 }],
        rows: rows,
      };
    },
  },

  alunos_ativos: {
    id: 'alunos_ativos',
    name: 'Alunos activos',
    description: 'Alunos com matrícula activa numa turma activa (os que estão a frequentar o ano lectivo).',
    formula: 'alunos distintos com matrícula activa numa turma activa',
    source: 'matriculas + turmas',
    period: 'situação actual',
    chart: null,
    keywords: [/alunos?\s+activ/, /alunos?\s+ativ/, /quantos\s+alunos\s+est[aã]o\s+activ/, /estudantes?\s+activ/, /estudantes?\s+ativ/, /contas?\s+activas?\s+dos?\s+alunos/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT COUNT(DISTINCT m.aluno_id) AS total
              FROM matriculas m
              INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
              WHERE m.status = 'ativa'`,
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: [{ label: 'Alunos activos', value: Number(rows[0]?.total) || 0 }],
        rows,
      };
    },
  },

  total_professores: {
    id: 'total_professores',
    name: 'Total de professores',
    description: 'Utilizadores com role professor.',
    formula: "COUNT(*) FROM usuarios WHERE role = 'professor'",
    source: 'usuarios',
    period: 'situação actual',
    chart: null,
    keywords: [/quantos\s+professores/, /total\s+de\s+professores/, /n[uú]mero\s+de\s+professores/, /quantos\s+docentes/, /total\s+de\s+docentes/, /corpo\s+docente/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: "SELECT COUNT(*) AS total FROM usuarios WHERE role = 'professor'",
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: [{ label: 'Professores', value: Number(rows[0]?.total) || 0 }],
        rows,
      };
    },
  },

  total_cursos: {
    id: 'total_cursos',
    name: 'Cursos disponíveis',
    description: 'Cursos com ativo = 1.',
    formula: 'COUNT(*) FROM cursos WHERE ativo = 1',
    source: 'cursos',
    period: 'situação actual',
    chart: null,
    keywords: [/quantos\s+cursos/, /cursos\s+dispon/, /cursos\s+existem/, /total\s+de\s+cursos/, /oferta\s+formativa/, /cursos\s+activos/, /cursos\s+ativos/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: 'SELECT id, nome FROM cursos WHERE ativo = 1 ORDER BY nome LIMIT 100',
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: [{ label: 'Cursos activos', value: rows.length }],
        table: {
          columns: [
            { key: 'id', label: 'ID' },
            { key: 'nome', label: 'Curso' },
          ],
          rows,
        },
        rows,
      };
    },
  },

  total_disciplinas: {
    id: 'total_disciplinas',
    name: 'Disciplinas registadas',
    description: 'Disciplinas com ativo = 1.',
    formula: 'COUNT(*) FROM disciplinas WHERE ativo = 1',
    source: 'disciplinas',
    period: 'situação actual',
    chart: null,
    keywords: [/quantas\s+disciplinas/, /disciplinas\s+regist/, /total\s+de\s+disciplinas/, /cadeiras\s+existem/, /total\s+de\s+cadeiras/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: 'SELECT COUNT(*) AS total FROM disciplinas WHERE ativo = 1',
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: [{ label: 'Disciplinas activas', value: Number(rows[0]?.total) || 0 }],
        rows,
      };
    },
  },

  total_turmas: {
    id: 'total_turmas',
    name: 'Turmas existentes',
    description: 'Turmas com ativo = 1.',
    formula: 'COUNT(*) FROM turmas WHERE ativo = 1',
    source: 'turmas',
    period: 'situação actual',
    chart: null,
    keywords: [/quantas\s+turmas/, /turmas\s+existem/, /total\s+de\s+turmas/, /turmas\s+activas/, /turmas\s+ativas/, /quantidade\s+de\s+turmas/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: 'SELECT COUNT(*) AS total FROM turmas WHERE ativo = 1',
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: [{ label: 'Turmas activas', value: Number(rows[0]?.total) || 0 }],
        rows,
      };
    },
  },

  matriculas_ativas: {
    id: 'matriculas_ativas',
    name: 'Matrículas activas',
    description: "Matrículas com status = 'ativa'.",
    formula: "COUNT(*) FROM matriculas WHERE status = 'ativa'",
    source: 'matriculas',
    period: 'situação actual',
    chart: null,
    keywords: [/matr[ií]culas?\s+activ/, /matr[ií]culas?\s+ativ/, /quantas\s+matr[ií]culas/, /n[uú]mero\s+de\s+matr[ií]culas\s+activas?/, /matriculados?\s+activos?/, /matriculados?\s+ativos?/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: "SELECT COUNT(*) AS total FROM matriculas WHERE status = 'ativa'",
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: [{ label: 'Matrículas activas', value: Number(rows[0]?.total) || 0 }],
        rows,
      };
    },
  },

  matriculas_por_estado: {
    id: 'matriculas_por_estado',
    name: 'Matrículas por estado',
    description: 'Contagem de matrículas agrupada por status.',
    formula: 'COUNT(*) GROUP BY status FROM matriculas',
    source: 'matriculas',
    period: 'situação actual',
    chart: 'pie',
    keywords: [/matr[ií]culas?\s+por\s+estado/, /estado\s+das?\s+matr[ií]culas/, /matr[ií]culas?\s+cancelad/, /matr[ií]culas?\s+conclu/, /situa[cç][aã]o\s+das?\s+matr[ií]culas/, /distribui[cç][aã]o\s+das?\s+matr[ií]culas/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT status AS etiqueta, COUNT(*) AS valor
              FROM matriculas
              GROUP BY status
              ORDER BY valor DESC`,
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: rows.map((row) => ({
          label: `Matrículas ${row.etiqueta}`,
          value: Number(row.valor) || 0,
        })),
        chart: {
          type: 'pie',
          title: 'Matrículas por estado',
          dataKey: 'valor',
          nameKey: 'etiqueta',
          data: rows.map((row) => ({
            etiqueta: String(row.etiqueta),
            valor: Number(row.valor) || 0,
          })),
        },
        table: {
          columns: [
            { key: 'etiqueta', label: 'Estado' },
            { key: 'valor', label: 'Quantidade' },
          ],
          rows: rows.map((row) => ({
            etiqueta: row.etiqueta,
            valor: Number(row.valor) || 0,
          })),
        },
        rows,
      };
    },
  },

  inscricoes_total: {
    id: 'inscricoes_total',
    name: 'Inscrições realizadas',
    description: 'Total de registos na tabela inscricoes.',
    formula: 'COUNT(*) FROM inscricoes',
    source: 'inscricoes',
    period: 'situação actual',
    chart: null,
    keywords: [/inscri[cç][oõ]es?\s+realiz/, /quantas\s+inscri/, /total\s+de\s+inscri/, /n[uú]mero\s+de\s+candidaturas/, /candidaturas?\s+recebid/, /inscri[cç][oõ]es?\s+por\s+estado/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT status AS etiqueta, COUNT(*) AS valor
              FROM inscricoes
              GROUP BY status
              ORDER BY valor DESC`,
        timeout: QUERY_TIMEOUT_MS,
      });
      const total = rows.reduce((sum, row) => sum + (Number(row.valor) || 0), 0);
      return {
        cards: [
          { label: 'Inscrições (total)', value: total },
          ...rows.map((row) => ({
            label: `Inscrições ${row.etiqueta}`,
            value: Number(row.valor) || 0,
          })),
        ],
        chart: {
          type: 'bar',
          title: 'Inscrições por estado',
          dataKey: 'valor',
          nameKey: 'etiqueta',
          data: rows.map((row) => ({
            etiqueta: String(row.etiqueta),
            valor: Number(row.valor) || 0,
          })),
        },
        rows,
      };
    },
  },

  alunos_por_curso: {
    id: 'alunos_por_curso',
    name: 'Distribuição de alunos por curso',
    description: 'Alunos distintos com matrícula activa, agrupados pelo curso da turma.',
    formula: 'COUNT(DISTINCT aluno_id) JOIN turmas/cursos WHERE matricula activa',
    source: 'matriculas + turmas + cursos',
    period: 'actual (matrículas activas)',
    chart: 'bar',
    keywords: [/distribui[cç][aã]o.*curso/, /alunos?\s+por\s+curso/, /curso\s+com\s+mais\s+alunos/, /quantos\s+alunos\s+tem\s+cada\s+curso/, /cursos?\s+com\s+mais\s+matriculados?/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT COALESCE(c.nome, 'Sem curso') AS etiqueta,
                     COUNT(DISTINCT m.aluno_id) AS valor
              FROM matriculas m
              INNER JOIN turmas t ON t.id = m.turma_id
              LEFT JOIN cursos c ON c.id = t.curso_id
              WHERE m.status = 'ativa'
              GROUP BY COALESCE(c.nome, 'Sem curso')
              ORDER BY valor DESC
              LIMIT 50`,
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: rows.slice(0, 5).map((row) => ({
          label: row.etiqueta,
          value: Number(row.valor) || 0,
        })),
        chart: {
          type: 'bar',
          title: 'Alunos por curso (matrículas activas)',
          dataKey: 'valor',
          nameKey: 'etiqueta',
          data: rows.map((row) => ({
            etiqueta: String(row.etiqueta),
            valor: Number(row.valor) || 0,
          })),
        },
        table: {
          columns: [
            { key: 'etiqueta', label: 'Curso' },
            { key: 'valor', label: 'Alunos' },
          ],
          rows: rows.map((row) => ({
            etiqueta: row.etiqueta,
            valor: Number(row.valor) || 0,
          })),
        },
        rows,
      };
    },
  },

  alunos_por_classe: {
    id: 'alunos_por_classe',
    name: 'Distribuição de alunos por classe',
    description: 'Alunos distintos com matrícula activa, agrupados por serie_classe da turma.',
    formula: 'COUNT(DISTINCT aluno_id) GROUP BY turmas.serie_classe',
    source: 'matriculas + turmas',
    period: 'actual (matrículas activas)',
    chart: 'bar',
    keywords: [/distribui[cç][aã]o.*classe/, /alunos?\s+por\s+classe/, /por\s+s[eé]rie/, /quantos\s+alunos\s+por\s+classe/, /matriculados?\s+por\s+classe/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT CASE WHEN t.serie_classe = 0 THEN 'Pré-escolar' ELSE CONCAT(t.serie_classe, 'ª classe') END AS etiqueta,
                     COUNT(DISTINCT m.aluno_id) AS valor
              FROM matriculas m
              INNER JOIN turmas t ON t.id = m.turma_id
              WHERE m.status = 'ativa'
              GROUP BY t.serie_classe
              ORDER BY t.serie_classe
              LIMIT 50`,
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        chart: {
          type: 'bar',
          title: 'Alunos por classe (matrículas activas)',
          dataKey: 'valor',
          nameKey: 'etiqueta',
          data: rows.map((row) => ({
            etiqueta: String(row.etiqueta),
            valor: Number(row.valor) || 0,
          })),
        },
        table: {
          columns: [
            { key: 'etiqueta', label: 'Classe' },
            { key: 'valor', label: 'Alunos' },
          ],
          rows: rows.map((row) => ({
            etiqueta: row.etiqueta,
            valor: Number(row.valor) || 0,
          })),
        },
        rows,
      };
    },
  },

  melhor_aluno_classe: {
    id: 'melhor_aluno_classe',
    name: 'Melhores alunos por classe, curso e trimestre',
    description: 'Ordena os alunos da classe pedida pela média das disciplinas do currículo no trimestre indicado. Se a classe estiver organizada por cursos, produz uma classificação separada para cada curso. Só entram alunos com as duas avaliações do trimestre em todas as disciplinas do currículo configurado.',
    formula: 'Média trimestral da disciplina = (nota parcial + nota trimestral) / 2; média do aluno = média das médias trimestrais de todas as disciplinas curriculares; ranking descendente.',
    source: 'matriculas + alunos + turmas + cursos + disciplinas + notas',
    period: 'trimestre e classe definidos pela pergunta',
    chart: 'bar',
    keywords: [
      /melhor(?:es)?\s+alun/,
      /alun(?:o|os|a|as)\s+(?:com\s+)?melhor\s+(?:m[eé]dia|nota|aproveitamento)/,
      /ranking\s+(?:dos?\s+)?alun/,
      /top\s+alun/,
    ],
    async run(question = '') {
      const classePedida = extractClassNumber(question);
      const selectedPeriod = selectAcademicPeriod(question);
      const trimestre = selectedPeriod.trimestres.length === 1
        ? selectedPeriod.trimestres[0]
        : null;

      if (classePedida == null || trimestre == null) {
        return {
          cards: [
            { label: 'Estado', value: 'Pergunta incompleta' },
            { label: 'Formato esperado', value: 'Melhor aluno da 10.ª classe no 1.º trimestre' },
          ],
          rows: [],
          period: selectedPeriod.periodo,
          insufficientData: true,
        };
      }

      const matrix = await loadStudentAcademicMatrix();
      const daClasse = matrix.filter((student) => student.classe === classePedida);
      const avaliados = daClasse.map((student) => avaliarAlunoNoPeriodo(student, [trimestre]));
      const elegiveis = avaliados.filter((student) =>
        student.curriculo_verificavel && student.completo && student.media_final != null
      );
      const incompletos = avaliados.filter((student) =>
        student.curriculo_verificavel && !student.completo
      );
      const semCurriculo = avaliados.filter((student) => !student.curriculo_verificavel);

      const cursos = new Map();
      for (const student of elegiveis) {
        const key = student.curso_id == null ? 'sem-curso' : String(student.curso_id);
        if (!cursos.has(key)) {
          cursos.set(key, {
            curso_id: student.curso_id,
            curso: student.curso || 'Sem curso identificado',
            alunos: [],
          });
        }
        cursos.get(key).alunos.push(student);
      }

      const ranking = [];
      for (const group of cursos.values()) {
        group.alunos.sort((a, b) =>
          b.media_final - a.media_final ||
          a.aluno.localeCompare(b.aluno, 'pt-PT')
        );
        let lastScore = null;
        let lastRank = 0;
        group.alunos.slice(0, 10).forEach((student, index) => {
          const score = student.media_final;
          if (lastScore == null || score !== lastScore) {
            lastRank = index + 1;
            lastScore = score;
          }
          ranking.push({
            posicao: lastRank,
            aluno: student.aluno,
            classe: student.classe,
            turma: student.turma,
            curso: group.curso,
            media_trimestral: score,
            disciplinas_avaliadas: student.disciplinas_avaliadas,
            disciplinas_positivas: student.disciplinas_positivas,
            disciplinas_negativas: student.disciplinas_negativas,
          });
        });
      }

      ranking.sort((a, b) =>
        String(a.curso).localeCompare(String(b.curso), 'pt-PT') ||
        a.posicao - b.posicao ||
        b.media_trimestral - a.media_trimestral
      );

      const melhores = ranking.filter((row) => row.posicao === 1);
      const cursosComResultados = cursos.size;
      const cards = [
        { label: 'Classe analisada', value: classePedida === 0 ? 'Pré-escolar' : `${classePedida}.ª classe` },
        { label: 'Trimestre analisado', value: `${trimestre}.º trimestre` },
        { label: 'Cursos com resultados', value: cursosComResultados },
        { label: 'Alunos avaliáveis', value: elegiveis.length },
        { label: 'Alunos com avaliações em falta', value: incompletos.length },
        { label: 'Alunos sem currículo confirmado', value: semCurriculo.length },
        { label: 'Melhor média encontrada', value: melhores.length ? Math.max(...melhores.map((row) => row.media_trimestral)) : 'Sem dados' },
      ];

      return {
        cards,
        chart: ranking.length ? {
          type: 'bar',
          title: `Top de alunos — ${classePedida === 0 ? 'Pré-escolar' : `${classePedida}.ª classe`} — ${trimestre}.º trimestre`,
          dataKey: 'media_trimestral',
          nameKey: 'aluno',
          data: ranking.map((row) => ({
            aluno: cursosComResultados > 1 ? `${row.aluno} — ${row.curso}` : row.aluno,
            media_trimestral: row.media_trimestral,
          })),
        } : null,
        table: {
          columns: [
            { key: 'posicao', label: 'Posição' },
            { key: 'aluno', label: 'Aluno' },
            { key: 'turma', label: 'Turma' },
            { key: 'curso', label: 'Curso' },
            { key: 'media_trimestral', label: 'Média trimestral' },
            { key: 'disciplinas_avaliadas', label: 'Disciplinas avaliadas' },
            { key: 'disciplinas_positivas', label: 'Disciplinas positivas' },
            { key: 'disciplinas_negativas', label: 'Disciplinas negativas' },
          ],
          rows: ranking,
        },
        rows: ranking,
        period: `${trimestre}.º trimestre — ${classePedida === 0 ? 'Pré-escolar' : `${classePedida}.ª classe`}`,
        individualData: true,
        insufficientData: ranking.length === 0,
      };
    },
  },

  aproveitamento_global: {
    id: 'aproveitamento_global',
    name: 'Aproveitamento académico por período',
    description: 'Interpreta o período na pergunta. Para trimestre isolado calcula apenas esse trimestre; até ao 2.º compara turmas; até ao 3.º ou anual apresenta alunos com resultado positivo ou negativo. Só considera alunos com todas as avaliações das disciplinas do currículo configurado.',
    formula: 'Média trimestral = (parcial + trimestral) / 2, arredondada a 1 casa; média acumulada por disciplina = média das médias trimestrais seleccionadas; aluno positivo = positivo em todas as disciplinas do currículo.',
    source: 'matriculas + alunos + turmas + disciplinas + notas',
    period: 'definido pela pergunta',
    chart: 'bar',
    keywords: [
      /aproveitamento\s+global/,
      /aprovados?\s+em\s+todas?\s+as?\s+disciplinas/,
      /reprovados?\s+em\s+alguma\s+disciplina/,
      /taxa\s+de\s+aprova/,
      /taxa\s+de\s+reprova/,
      /percentagem\s+de\s+aprova/,
      /desempenho\s+por\s+turma/,
      /aproveitamento\s+por\s+turma/,
      /comparar\s+turmas/,
      /ranking\s+das?\s+turmas/,
      /aproveitamento\s+anual/,
      /turmas?.*alunos.*aprovad/,
      /melhor.*aproveitamento/,
      /qual\s+turma.*(?:melhor|pior).*aproveitamento/,
      /turma.*(?:melhor|pior).*aproveitamento/,
    ],
    async run(question = '') {
      const selection = selectAcademicPeriod(question);
      const matrix = await loadStudentAcademicMatrix();
      const evaluated = matrix.map((student) => avaliarAlunoNoPeriodo(student, selection.trimestres));
      const verificados = evaluated.filter((student) => student.curriculo_verificavel);
      const avaliaveis = verificados.filter((student) => student.completo);
      const incompletos = verificados.filter((student) => !student.completo);
      const semCurriculo = evaluated.filter((student) => !student.curriculo_verificavel);
      const positivos = avaliaveis.filter((student) => student.situacao === 'positivo');
      const negativos = avaliaveis.filter((student) => student.situacao === 'negativo');
      const rows = construirResumoTurmas(evaluated, selection.periodo);
      const turmasComparaveis = rows.filter((row) => row.alunos_avaliaveis > 0);

      const cards = [
        { label: 'Período analisado', value: selection.periodo },
        { label: 'Alunos avaliáveis', value: avaliaveis.length },
        { label: 'Alunos com resultado positivo', value: positivos.length },
        { label: 'Alunos com resultado negativo', value: negativos.length },
        { label: 'Alunos com avaliações em falta', value: incompletos.length },
        { label: 'Alunos em turmas sem currículo confirmado', value: semCurriculo.length },
        { label: 'Taxa global de aprovação (%)', value: percentagem(positivos.length, avaliaveis.length) ?? 'Sem dados' },
      ];

      if (selection.tipo === 'alunos') {
        const studentRows = avaliaveis
          .map((student) => ({
            aluno: student.aluno,
            turma: student.turma,
            classe: student.classe,
            media_final: student.media_final,
            disciplinas_avaliadas: student.disciplinas_avaliadas,
            disciplinas_positivas: student.disciplinas_positivas,
            disciplinas_negativas: student.disciplinas_negativas,
            situacao: student.situacao === 'positivo' ? 'Positivo' : 'Negativo',
          }))
          .sort((a, b) => a.situacao.localeCompare(b.situacao) || b.media_final - a.media_final);

        return {
          cards,
          chart: turmasComparaveis.length ? {
            type: 'bar',
            title: `Taxa de aprovação por turma — ${selection.periodo}`,
            dataKey: 'valor',
            nameKey: 'etiqueta',
            data: turmasComparaveis.map((row) => ({
              etiqueta: row.turma,
              valor: row.taxa_aprovacao,
            })),
          } : null,
          table: {
            columns: [
              { key: 'aluno', label: 'Aluno' },
              { key: 'turma', label: 'Turma' },
              { key: 'classe', label: 'Classe' },
              { key: 'media_final', label: 'Média final' },
              { key: 'disciplinas_avaliadas', label: 'Disciplinas avaliadas' },
              { key: 'disciplinas_positivas', label: 'Disciplinas positivas' },
              { key: 'disciplinas_negativas', label: 'Disciplinas negativas' },
              { key: 'situacao', label: 'Resultado' },
            ],
            rows: studentRows,
          },
          rows: studentRows,
          period: selection.periodo,
          individualData: true,
          insufficientData: avaliaveis.length === 0,
        };
      }

      const tableRows = rows.map((row) => ({
        turma: row.turma,
        classe: row.classe,
        alunos_avaliaveis: row.alunos_avaliaveis,
        positivos: row.positivos,
        negativos: row.negativos,
        incompletos: row.incompletos,
        sem_curriculo: row.sem_curriculo,
        taxa_aprovacao: row.taxa_aprovacao,
        taxa_reprovacao: row.taxa_reprovacao,
      }));
      return {
        cards,
        chart: turmasComparaveis.length ? {
          type: 'bar',
          title: `Taxa de aprovação por turma — ${selection.periodo}`,
          dataKey: 'valor',
          nameKey: 'etiqueta',
          data: turmasComparaveis.map((row) => ({
            etiqueta: row.turma,
            valor: row.taxa_aprovacao,
          })),
        } : null,
        table: {
          columns: [
            { key: 'turma', label: 'Turma' },
            { key: 'classe', label: 'Classe' },
            { key: 'alunos_avaliaveis', label: 'Alunos avaliáveis' },
            { key: 'positivos', label: 'Alunos positivos' },
            { key: 'negativos', label: 'Alunos negativos' },
            { key: 'incompletos', label: 'Avaliações em falta' },
            { key: 'sem_curriculo', label: 'Sem currículo confirmado' },
            { key: 'taxa_aprovacao', label: 'Taxa de aprovação (%)' },
            { key: 'taxa_reprovacao', label: 'Taxa de reprovação (%)' },
          ],
          rows: tableRows,
        },
        rows: tableRows,
        period: selection.periodo,
        insufficientData: avaliaveis.length === 0,
      };
    },
  },

  desempenho_por_turma: {
    id: 'desempenho_por_turma',
    name: 'Aproveitamento trimestral por turma',
    description: 'Avalia cada aluno por disciplina e trimestre usando a média da parcial e da trimestral. Só inclui resultados completos na taxa de aprovação.',
    formula: 'Média trimestral = (parcial + trimestral) / 2; aprovação conforme escala da classe; taxa = aprovados / resultados completos * 100',
    source: 'notas + matriculas + turmas + disciplinas',
    period: 'trimestres com parcial e trimestral lançadas',
    chart: 'bar',
    keywords: [/desempenho\s+por\s+turma/, /aproveitamento\s+por\s+turma/, /turma\s+com\s+melhor\s+aproveitamento/, /turma\s+com\s+pior\s+aproveitamento/, /comparar\s+turmas/, /comparação\s+entre\s+turmas/, /ranking\s+das?\s+turmas/, /qual\s+turma.*pior\s+aproveitamento/],
    async run() {
      const outcomes = await loadTrimestreOutcomes();
      const groups = new Map();
      for (const item of outcomes) {
        const groupKey = `${item.turma_id}:${item.trimestre}`;
        if (!groups.has(groupKey)) groups.set(groupKey, {
          turma_id: Number(item.turma_id), trimestre: item.trimestre,
          etiqueta: `${item.turma} — ${item.trimestre}.º trimestre`, classe: item.classe,
          resultados_completos: 0, incompletos: 0, aprovados: 0, reprovados: 0, soma_percentual: 0,
        });
        const g = groups.get(groupKey);
        if (!item.completo) { g.incompletos += 1; continue; }
        g.resultados_completos += 1; g.soma_percentual += item.media_percentual;
        if (item.situacao === 'aprovado') g.aprovados += 1; else g.reprovados += 1;
      }
      const rows = [...groups.values()].map((g) => ({
        ...g,
        media_percentual: g.resultados_completos ? Math.round((g.soma_percentual / g.resultados_completos) * 100) / 100 : null,
        taxa_aprovacao: percentagem(g.aprovados, g.resultados_completos),
        taxa_reprovacao: percentagem(g.reprovados, g.resultados_completos),
      })).sort((a, b) => (b.taxa_aprovacao ?? -1) - (a.taxa_aprovacao ?? -1));
      const avaliaveis = rows.filter((r) => r.resultados_completos > 0);
      return {
        cards: [
          { label: 'Turmas analisadas', value: rows.length },
          { label: 'Resultados completos', value: rows.reduce((s, r) => s + r.resultados_completos, 0) },
          { label: 'Resultados incompletos', value: rows.reduce((s, r) => s + r.incompletos, 0) },
          { label: 'Taxa média de aprovação (%)', value: avaliaveis.length ? Math.round((avaliaveis.reduce((s, r) => s + (r.taxa_aprovacao || 0), 0) / avaliaveis.length) * 10) / 10 : 'Sem dados' },
        ],
        chart: { type: 'bar', title: 'Taxa de aprovação trimestral por turma (%)', dataKey: 'valor', nameKey: 'etiqueta',
          data: avaliaveis.map((r) => ({ etiqueta: r.etiqueta, valor: r.taxa_aprovacao })) },
        table: { columns: [
          { key: 'etiqueta', label: 'Turma / trimestre' }, { key: 'classe', label: 'Classe' }, { key: 'trimestre', label: 'Trimestre' },
          { key: 'resultados_completos', label: 'Resultados completos' }, { key: 'incompletos', label: 'Incompletos' },
          { key: 'media_percentual', label: 'Média trimestral (%)' }, { key: 'aprovados', label: 'Aprovados' },
          { key: 'reprovados', label: 'Reprovados' }, { key: 'taxa_aprovacao', label: 'Taxa de aprovação (%)' },
        ], rows: rows.map(({ soma_percentual, ...row }) => row) },
        rows, insufficientData: avaliaveis.length === 0,
      };
    },
  },

  desempenho_por_professor: {
    id: 'desempenho_por_professor',
    name: 'Resultados trimestrais associados ao professor',
    description: 'Resultados trimestrais completos das turmas e disciplinas atribuídas a cada professor (atribuição real da turma). Não mede causalidade nem qualidade pedagógica individual.',
    formula: 'Média das duas avaliações por aluno/disciplina/trimestre; o resultado pertence ao professor atribuído a essa turma e disciplina (se houver mais de um, não é atribuído).',
    source: 'notas + turma_professores + usuarios + matriculas + turmas + disciplinas',
    period: 'resultados completos das turmas e disciplinas atribuídas',
    chart: 'bar',
    keywords: [/desempenho\s+por\s+professor/, /aproveitamento\s+por\s+professor/, /professor\s+com\s+melhor\s+aproveitamento/, /professor\s+com\s+pior\s+aproveitamento/, /comparar\s+professores/, /comparação\s+entre\s+professores/, /ranking\s+dos?\s+professores/, /resultados?\s+dos?\s+professores/, /qual\s+professor.*melhor\s+aproveitamento/],
    async run() {
      const outcomes = await loadTrimestreOutcomes();
      const atribuiveis = outcomes.filter((i) => i.completo && i.professor_id != null && i.professor_nome);
      const grupos = new Map();
      for (const item of atribuiveis) {
        const groupKey = `${item.professor_id}:${item.trimestre}`;
        if (!grupos.has(groupKey)) grupos.set(groupKey, {
          professor_id: item.professor_id, trimestre: item.trimestre,
          etiqueta: `${item.professor_nome} — ${item.trimestre}.º trimestre`,
          resultados_completos: 0, aprovados: 0, reprovados: 0, soma_percentual: 0,
        });
        const g = grupos.get(groupKey);
        g.resultados_completos += 1; g.soma_percentual += item.media_percentual;
        if (item.situacao === 'aprovado') g.aprovados += 1; else g.reprovados += 1;
      }
      const rows = [...grupos.values()].map((g) => ({
        ...g, media_percentual: Math.round((g.soma_percentual / g.resultados_completos) * 100) / 100,
        taxa_aprovacao: percentagem(g.aprovados, g.resultados_completos),
      })).sort((a, b) => b.taxa_aprovacao - a.taxa_aprovacao);
      return {
        cards: [
          { label: 'Professores analisados', value: new Set(rows.map((r) => r.professor_id)).size },
          { label: 'Resultados atribuíveis', value: atribuiveis.length },
          { label: 'Resultados não atribuíveis', value: outcomes.filter((i) => i.completo && (!i.professor_id || !i.professor_nome)).length },
        ],
        chart: { type: 'bar', title: 'Taxa de aprovação dos resultados atribuíveis (%)', dataKey: 'valor', nameKey: 'etiqueta',
          data: rows.map((r) => ({ etiqueta: r.etiqueta, valor: r.taxa_aprovacao })) },
        table: { columns: [
          { key: 'etiqueta', label: 'Professor / trimestre' }, { key: 'trimestre', label: 'Trimestre' }, { key: 'resultados_completos', label: 'Resultados completos' },
          { key: 'media_percentual', label: 'Média trimestral (%)' }, { key: 'aprovados', label: 'Aprovados' },
          { key: 'reprovados', label: 'Reprovados' }, { key: 'taxa_aprovacao', label: 'Taxa de aprovação (%)' },
        ], rows },
        rows, insufficientData: rows.length === 0,
      };
    },
  },

  taxa_notas_positivas: {
    id: 'taxa_notas_positivas',
    name: 'Taxa de aprovação trimestral por disciplina',
    description: 'Percentagem de resultados aluno-disciplina-trimestre aprovados após calcular a média da parcial e da trimestral. Registos incompletos não entram no denominador.',
    formula: 'Resultados aprovados / resultados completos * 100; mínimo 5/10 até à 6.ª classe e 10/20 da 7.ª à 13.ª',
    source: 'notas + matriculas + turmas + disciplinas',
    period: 'trimestres com as duas avaliações lançadas',
    chart: 'pie',
    keywords: [/taxa\s+de\s+aprova/, /taxa\s+de\s+reprova/, /percentagem\s+de\s+aprova/, /notas?\s+positivas?/, /aproveitamento\s+global/, /percentual\s+de\s+notas\s+positivas/, /quantas\s+notas\s+negativas/],
    async run(question = '') {
      const scope = scopeOutcomes(await loadTrimestreOutcomes(), question, 'trimestres com as duas avaliações lançadas');
      const outcomes = scope.filtrados;
      const completos = outcomes.filter((i) => i.completo);
      const aprovados = completos.filter((i) => i.situacao === 'aprovado').length;
      const reprovados = completos.length - aprovados;
      const incompletos = outcomes.length - completos.length;
      const taxa = percentagem(aprovados, completos.length);
      return {
        cards: [
          { label: 'Resultados aluno-disciplina-trimestre', value: outcomes.length },
          { label: 'Resultados completos', value: completos.length },
          { label: 'Resultados incompletos', value: incompletos },
          { label: 'Aprovados', value: aprovados },
          { label: 'Reprovados', value: reprovados },
          { label: 'Taxa de aprovação trimestral (%)', value: taxa == null ? 'Sem dados' : taxa },
        ],
        chart: completos.length ? { type: 'pie', title: 'Resultados trimestrais completos', dataKey: 'valor', nameKey: 'etiqueta',
          data: [{ etiqueta: 'Aprovados', valor: aprovados }, { etiqueta: 'Reprovados', valor: reprovados }] } : null,
        rows: outcomes, insufficientData: completos.length === 0, period: scope.periodo,
      };
    },
  },

  media_por_disciplina: {
    id: 'media_por_disciplina',
    name: 'Média trimestral por disciplina',
    description: 'Compara a média dos resultados trimestrais completos por disciplina, normalizada para percentagem para não misturar escalas 0–10 e 0–20.',
    formula: 'AVG(((nota_parcial + nota_trimestral) / 2) / escala_maxima * 100) agrupado por disciplina.',
    source: 'notas + disciplinas + matriculas + turmas',
    period: 'trimestres completos',
    chart: 'bar',
    keywords: [/m[eé]dia.*disciplina/, /aproveitamento\s+por\s+disciplina/, /disciplinas?\s+com\s+maior\s+n[uú]mero\s+de\s+negativ/, /melhor\s+disciplina/, /pior\s+disciplina/, /disciplina\s+com\s+menor\s+m[eé]dia/, /disciplina\s+com\s+maior\s+m[eé]dia/, /m[eé]dia.*cadeira/, /cadeira.*m[eé]dia/, /cadeira.*mais\s+baixa/, /cadeira.*pior/],
    async run(question = '') {
      const scope = scopeOutcomes(await loadTrimestreOutcomes(), question, 'trimestres completos');
      const outcomes = scope.filtrados.filter((i) => i.completo);
      const groups = new Map();
      for (const item of outcomes) {
        const groupKey = `${item.disciplina_id}:${item.trimestre}`;
        if (!groups.has(groupKey)) groups.set(groupKey, {
          disciplina_id: Number(item.disciplina_id), trimestre: item.trimestre,
          etiqueta: `${item.disciplina} — ${item.trimestre}.º trimestre`,
          resultados: 0, aprovados: 0, reprovados: 0, soma_percentual: 0,
        });
        const g = groups.get(groupKey);
        g.resultados += 1; g.soma_percentual += item.media_percentual;
        if (item.situacao === 'aprovado') g.aprovados += 1; else g.reprovados += 1;
      }
      const rows = [...groups.values()].map((g) => ({
        ...g, valor: Math.round((g.soma_percentual / g.resultados) * 100) / 100,
        taxa_aprovacao: percentagem(g.aprovados, g.resultados),
      })).sort((a, b) => a.valor - b.valor);
      const excluidos = scope.filtrados.length - outcomes.length;
      return {
        cards: rows.length ? [
          { label: 'Disciplina com média mais baixa', value: rows[0].etiqueta },
          { label: 'Média dessa disciplina (% da escala)', value: rows[0].valor },
          { label: 'Disciplina com média mais alta', value: rows[rows.length - 1].etiqueta },
          { label: 'Resultados completos considerados', value: outcomes.length },
          { label: 'Resultados incompletos excluídos', value: excluidos },
        ] : [],
        chart: { type: 'bar', title: 'Média trimestral normalizada por disciplina (%)', dataKey: 'valor', nameKey: 'etiqueta',
          data: rows.map((r) => ({ etiqueta: r.etiqueta, valor: r.valor })) },
        table: { columns: [
          { key: 'etiqueta', label: 'Disciplina / trimestre' }, { key: 'trimestre', label: 'Trimestre' }, { key: 'valor', label: 'Média trimestral (%)' },
          { key: 'resultados', label: 'Resultados completos' }, { key: 'aprovados', label: 'Aprovados' },
          { key: 'reprovados', label: 'Reprovados' }, { key: 'taxa_aprovacao', label: 'Taxa de aprovação (%)' },
        ], rows },
        rows, insufficientData: rows.length === 0, period: scope.periodo,
      };
    },
  },

  faltas_distribuicao: {
    id: 'faltas_distribuicao',
    name: 'Distribuição de faltas',
    description: 'Total de faltas por disciplina (agregado, sem identificação de alunos).',
    formula: 'COUNT(*) FROM faltas GROUP BY disciplina',
    source: 'faltas + disciplinas',
    period: 'todos os registos disponíveis',
    chart: 'bar',
    keywords: [/distribui[cç][aã]o\s+das?\s+faltas/, /faltas/, /assiduidade/, /disciplina\s+com\s+mais\s+faltas/, /maior\s+absentismo/, /aus[eê]ncias/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT d.nome AS etiqueta, COUNT(*) AS valor
              FROM faltas f
              INNER JOIN disciplinas d ON d.id = f.disciplina_id
              GROUP BY d.id, d.nome
              ORDER BY valor DESC
              LIMIT 30`,
        timeout: QUERY_TIMEOUT_MS,
      });
      const [totalRows] = await analyticsDb.query({
        sql: 'SELECT COUNT(*) AS total FROM faltas',
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: [{ label: 'Total de faltas', value: Number(totalRows[0]?.total) || 0 }],
        chart: {
          type: 'bar',
          title: 'Faltas por disciplina',
          dataKey: 'valor',
          nameKey: 'etiqueta',
          data: rows.map((row) => ({
            etiqueta: String(row.etiqueta),
            valor: Number(row.valor) || 0,
          })),
        },
        table: {
          columns: [
            { key: 'etiqueta', label: 'Disciplina' },
            { key: 'valor', label: 'Faltas' },
          ],
          rows: rows.map((row) => ({
            etiqueta: row.etiqueta,
            valor: Number(row.valor) || 0,
          })),
        },
        rows,
        insufficientData: rows.length === 0,
      };
    },
  },

  actividade_periodos: {
    id: 'actividade_periodos',
    name: 'Desempenho por trimestre',
    description: 'Compara médias e taxas de aprovação dos resultados completos de cada trimestre. Não trata avaliações individuais como aprovações independentes.',
    formula: 'Média da parcial e trimestral por aluno/disciplina/trimestre, agregada por trimestre.',
    source: 'notas + matriculas + turmas + disciplinas',
    period: '1.º, 2.º e 3.º trimestres completos',
    chart: 'line',
    keywords: [/per[ií]odos?\s+com\s+maior/, /evolu[cç][aã]o.*desempenho/, /actividade\s+acad[eé]mica/, /atividade\s+acad[eé]mica/, /por\s+per[ií]odo/, /evolu[cç][aã]o\s+das?\s+notas/, /desempenho\s+ao\s+longo\s+do\s+ano/],
    async run() {
      const outcomes = await loadTrimestreOutcomes();
      const labels = { 1: '1.º trimestre', 2: '2.º trimestre', 3: '3.º trimestre' };
      const groups = new Map();
      for (const item of outcomes) {
        if (!groups.has(item.trimestre)) groups.set(item.trimestre, {
          trimestre: item.trimestre, etiqueta: labels[item.trimestre],
          resultados_completos: 0, incompletos: 0, aprovados: 0, reprovados: 0, soma_percentual: 0,
        });
        const g = groups.get(item.trimestre);
        if (!item.completo) { g.incompletos += 1; continue; }
        g.resultados_completos += 1; g.soma_percentual += item.media_percentual;
        if (item.situacao === 'aprovado') g.aprovados += 1; else g.reprovados += 1;
      }
      const rows = [...groups.values()].sort((a, b) => a.trimestre - b.trimestre).map((g) => ({
        ...g,
        media_percentual: g.resultados_completos ? Math.round((g.soma_percentual / g.resultados_completos) * 100) / 100 : null,
        taxa_aprovacao: percentagem(g.aprovados, g.resultados_completos),
      }));
      return {
        cards: rows.length ? [
          { label: 'Trimestres com registos', value: rows.length },
          { label: 'Resultados completos', value: rows.reduce((s, r) => s + r.resultados_completos, 0) },
          { label: 'Resultados incompletos', value: rows.reduce((s, r) => s + r.incompletos, 0) },
        ] : [],
        chart: { type: 'line', title: 'Média trimestral normalizada (%)', dataKey: 'media_percentual', nameKey: 'etiqueta',
          data: rows.filter((r) => r.resultados_completos).map((r) => ({ etiqueta: r.etiqueta, media_percentual: r.media_percentual, taxa_aprovacao: r.taxa_aprovacao })) },
        table: { columns: [
          { key: 'etiqueta', label: 'Trimestre' }, { key: 'resultados_completos', label: 'Resultados completos' },
          { key: 'incompletos', label: 'Incompletos' }, { key: 'media_percentual', label: 'Média (%)' },
          { key: 'taxa_aprovacao', label: 'Taxa de aprovação (%)' },
        ], rows },
        rows, insufficientData: rows.every((r) => !r.resultados_completos),
      };
    },
  },

  resumo_executivo: {
    id: 'resumo_executivo',
    name: 'Resumo executivo',
    description: 'Indicadores estruturais e resultados de aprovação trimestral calculados por aluno e disciplina, sem contar notas individuais como aprovações.',
    formula: 'Contagens institucionais + taxa de aprovação dos resultados aluno-disciplina-trimestre completos.',
    source: 'alunos, usuarios, cursos, turmas, disciplinas, matriculas, inscricoes, notas',
    period: 'situação actual + resultados trimestrais completos',
    chart: 'bar',
    keywords: [/resumo\s+executivo/, /indicadores?\s+[uú]teis/, /tend[eê]ncias?/, /panorama/, /vis[aã]o\s+geral/, /vis[aã]o\s+global/, /situa[cç][aã]o\s+geral/, /estado\s+geral\s+do\s+col[eé]gio/, /como\s+est[aá]\s+o\s+col[eé]gio/, /relat[oó]rio\s+de\s+gest[aã]o/, /indicadores\s+da\s+escola/, /balan[cç]o\s+da\s+institui[cç][aã]o/, /faz\s+um\s+resumo\s+da\s+escola/],
    async run() {
      const [alunos, activos, professores, cursos, turmas, disciplinas, matriculas, inscricoes, outcomes] = await Promise.all([
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM alunos', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: "SELECT COUNT(DISTINCT m.aluno_id) AS total FROM matriculas m INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1 WHERE m.status = 'ativa'", timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: "SELECT COUNT(*) AS total FROM usuarios WHERE role = 'professor'", timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM cursos WHERE ativo = 1', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM turmas WHERE ativo = 1', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM disciplinas WHERE ativo = 1', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: "SELECT COUNT(*) AS total FROM matriculas WHERE status = 'ativa'", timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM inscricoes', timeout: QUERY_TIMEOUT_MS }),
        loadTrimestreOutcomes(),
      ]);
      const counts = [alunos, activos, professores, cursos, turmas, disciplinas, matriculas, inscricoes]
        .map((result) => Number(result[0]?.[0]?.total) || 0);
      const [totalAlunos, totalActivos, totalProfessores, totalCursos, totalTurmas, totalDisciplinas, totalMatriculas, totalInscricoes] = counts;
      const completos = outcomes.filter((i) => i.completo);
      const aprovados = completos.filter((i) => i.situacao === 'aprovado').length;
      const reprovados = completos.length - aprovados;
      const incompletos = outcomes.length - completos.length;
      const taxa = percentagem(aprovados, completos.length);
      const data = [
        { etiqueta: 'Alunos registados', valor: totalAlunos }, { etiqueta: 'Alunos activos', valor: totalActivos },
        { etiqueta: 'Professores', valor: totalProfessores }, { etiqueta: 'Cursos activos', valor: totalCursos },
        { etiqueta: 'Turmas activas', valor: totalTurmas }, { etiqueta: 'Disciplinas activas', valor: totalDisciplinas },
        { etiqueta: 'Matrículas activas', valor: totalMatriculas }, { etiqueta: 'Inscrições', valor: totalInscricoes },
      ];
      return {
        cards: [
          ...data.map((item) => ({ label: item.etiqueta, value: item.valor })),
          { label: 'Resultados trimestrais completos', value: completos.length },
          { label: 'Resultados incompletos', value: incompletos },
          { label: 'Aprovados por disciplina/trimestre', value: aprovados },
          { label: 'Reprovados por disciplina/trimestre', value: reprovados },
          { label: 'Taxa de aprovação trimestral (%)', value: taxa == null ? 'Sem dados' : taxa },
        ],
        chart: { type: 'bar', title: 'Indicadores estruturais da instituição', dataKey: 'valor', nameKey: 'etiqueta', data },
        rows: data, insufficientData: completos.length === 0,
      };
    },
  },

  diagnostico_integrado: {
    id: 'diagnostico_integrado',
    name: 'Diagnóstico integrado do colégio',
    description: 'Cruza indicadores institucionais com resultados académicos completos e incompletos por classe, disciplina e trimestre.',
    formula: 'Situação actual + agregação dos resultados por classe/disciplina/trimestre; aprovação = resultados completos positivos / resultados completos.',
    source: 'alunos, usuarios, cursos, turmas, disciplinas, matriculas, inscricoes, notas',
    period: 'situação actual + resultados por classe, disciplina e trimestre',
    chart: 'bar',
    keywords: [],
    async run() {
      const [alunos, activos, professores, cursos, turmas, disciplinas, matriculas, inscricoes, outcomes] = await Promise.all([
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM alunos', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: "SELECT COUNT(DISTINCT m.aluno_id) AS total FROM matriculas m INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1 WHERE m.status = 'ativa'", timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: "SELECT COUNT(*) AS total FROM usuarios WHERE role = 'professor'", timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM cursos WHERE ativo = 1', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM turmas WHERE ativo = 1', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM disciplinas WHERE ativo = 1', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: "SELECT COUNT(*) AS total FROM matriculas WHERE status = 'ativa'", timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM inscricoes', timeout: QUERY_TIMEOUT_MS }),
        loadTrimestreOutcomes(),
      ]);

      const counts = [alunos, activos, professores, cursos, turmas, disciplinas, matriculas, inscricoes]
        .map((result) => Number(result[0]?.[0]?.total) || 0);
      const [totalAlunos, totalActivos, totalProfessores, totalCursos, totalTurmas, totalDisciplinas, totalMatriculas, totalInscricoes] = counts;

      const groups = new Map();
      for (const item of outcomes) {
        const key = [item.classe, item.disciplina_id, item.trimestre].join(':');
        if (!groups.has(key)) {
          const classeLabel = item.classe === 0 ? 'Pré-escolar' : `${item.classe}.ª classe`;
          groups.set(key, {
            classe: item.classe,
            classe_etiqueta: classeLabel,
            disciplina_id: Number(item.disciplina_id),
            disciplina: item.disciplina,
            trimestre: item.trimestre,
            resultados_completos: 0,
            incompletos: 0,
            aprovados: 0,
            reprovados: 0,
            soma_media_percentual: 0,
          });
        }
        const group = groups.get(key);
        if (!item.completo) {
          group.incompletos += 1;
          continue;
        }
        group.resultados_completos += 1;
        group.soma_media_percentual += Number(item.media_percentual) || 0;
        if (item.situacao === 'aprovado') group.aprovados += 1;
        else group.reprovados += 1;
      }

      const rows = [...groups.values()].map((group) => ({
        ...group,
        media_percentual: group.resultados_completos
          ? Math.round((group.soma_media_percentual / group.resultados_completos) * 100) / 100
          : null,
        taxa_aprovacao: percentagem(group.aprovados, group.resultados_completos),
        etiqueta: `${group.classe_etiqueta} · ${group.disciplina} · ${group.trimestre}.º trimestre`,
      })).sort((a, b) =>
        a.classe - b.classe ||
        a.trimestre - b.trimestre ||
        a.disciplina.localeCompare(b.disciplina, 'pt-PT')
      );

      const completos = outcomes.filter((item) => item.completo);
      const aprovados = completos.filter((item) => item.situacao === 'aprovado').length;
      const reprovados = completos.length - aprovados;
      const incompletos = outcomes.length - completos.length;
      const taxaGlobal = percentagem(aprovados, completos.length);
      const minimumSample = 5;
      const comparable = rows.filter((row) =>
        row.resultados_completos >= minimumSample && row.taxa_aprovacao != null
      );
      const belowThreshold = rows.filter((row) =>
        row.resultados_completos > 0 && row.resultados_completos < minimumSample
      );
      const best = comparable.reduce((selected, row) =>
        !selected || row.taxa_aprovacao > selected.taxa_aprovacao ? row : selected, null
      );
      const worst = comparable.reduce((selected, row) =>
        !selected || row.taxa_aprovacao < selected.taxa_aprovacao ? row : selected, null
      );
      const lowestGroups = [...comparable]
        .sort((a, b) => a.taxa_aprovacao - b.taxa_aprovacao)
        .slice(0, 10);

      const structural = [
        { etiqueta: 'Alunos registados', valor: totalAlunos },
        { etiqueta: 'Alunos activos', valor: totalActivos },
        { etiqueta: 'Professores', valor: totalProfessores },
        { etiqueta: 'Cursos activos', valor: totalCursos },
        { etiqueta: 'Turmas activas', valor: totalTurmas },
        { etiqueta: 'Disciplinas activas', valor: totalDisciplinas },
        { etiqueta: 'Matrículas activas', valor: totalMatriculas },
        { etiqueta: 'Inscrições', valor: totalInscricoes },
      ];

      return {
        cards: [
          ...structural.map((item) => ({ label: item.etiqueta, value: item.valor })),
          { label: 'Resultados académicos completos', value: completos.length },
          { label: 'Resultados académicos incompletos', value: incompletos },
          { label: 'Aprovados por disciplina/trimestre', value: aprovados },
          { label: 'Reprovados por disciplina/trimestre', value: reprovados },
          { label: 'Taxa de aprovação dos resultados (%)', value: taxaGlobal == null ? 'Sem dados' : taxaGlobal },
          { label: 'Grupos com amostra suficiente (n ≥ 5)', value: comparable.length },
          { label: 'Grupos com amostra reduzida (n = 1–4)', value: belowThreshold.length },
          { label: 'Grupos académicos encontrados', value: rows.length },
        ],
        chart: {
          type: 'bar',
          title: 'Menores taxas observadas por classe e disciplina (n ≥ 5)',
          dataKey: 'taxa_aprovacao',
          nameKey: 'etiqueta',
          data: lowestGroups.map((row) => ({
            etiqueta: row.etiqueta,
            taxa_aprovacao: row.taxa_aprovacao,
            resultados_completos: row.resultados_completos,
          })),
        },
        table: {
          columns: [
            { key: 'classe_etiqueta', label: 'Classe' },
            { key: 'disciplina', label: 'Disciplina' },
            { key: 'trimestre', label: 'Trimestre' },
            { key: 'resultados_completos', label: 'Resultados completos' },
            { key: 'incompletos', label: 'Incompletos' },
            { key: 'media_percentual', label: 'Média normalizada (%)' },
            { key: 'taxa_aprovacao', label: 'Taxa positiva (%)' },
          ],
          rows: rows.slice(0, 80),
        },
        rows,
        insightData: {
          minimumSample,
          totalGroups: rows.length,
          comparableGroups: comparable.length,
          belowThresholdGroups: belowThreshold.length,
          best: best ? {
            etiqueta: best.etiqueta,
            taxa_aprovacao: best.taxa_aprovacao,
            resultados_completos: best.resultados_completos,
          } : null,
          worst: worst ? {
            etiqueta: worst.etiqueta,
            taxa_aprovacao: worst.taxa_aprovacao,
            resultados_completos: worst.resultados_completos,
          } : null,
        },
        insufficientData: completos.length === 0,
      };
    },
  },

  // Desempenho institucional e painel da direcção (ai.metrics.institutional).
  ...institutional.build({ analyticsDb, timeout: QUERY_TIMEOUT_MS, loadStudentAcademicMatrix }),
  ...extra.build({ analyticsDb, timeout: QUERY_TIMEOUT_MS, loadStudentAcademicMatrix, loadTrimestreOutcomes }),
  ...annual.build({ analyticsDb, timeout: QUERY_TIMEOUT_MS, loadStudentAcademicMatrix }),
  // Análise avançada: estatística, diagnóstico, cenários, previsão e modelo analítico.
  ...advanced.build({ analyticsDb, timeout: QUERY_TIMEOUT_MS, loadStudentAcademicMatrix }),
};

// Fase 4: composições sobre as métricas acima (análise combinada).
const METRICS = Object.freeze({
  ...BASE_METRICS,
  ...composite.build({ metrics: BASE_METRICS, loadStudentAcademicMatrix }),
});

function listMetrics() {
  return Object.values(METRICS).map((metric) => ({
    id: metric.id,
    name: metric.name,
    description: metric.description,
    formula: metric.formula,
    source: metric.source,
    period: metric.period,
  }));
}

function normalizeQuestion(question) {
  return String(question || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-PT')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchMetric(question) {
  const normalized = normalizeQuestion(question);
  if (!normalized) return null;

  // Métricas da Fase 3 (alunos, professores, turmas, faltas, inscrições,
  // dados) — mais específicas, por isso antes das gerais. O painel continua
  // a ter prioridade.
  // Fase 4: perguntas que combinam vários indicadores.
  const combinada = composite.matchComposite(normalized);
  if (combinada) return METRICS[combinada];

  // Análise avançada (cenários, previsão, correlações, dispersão, modelo analítico).
  const avancada = advanced.matchAdvanced(normalized);
  if (avancada) return METRICS[avancada];

  // Metas e semáforos: o painel da direcção.
  if (/\b(indicadores?|metas?|semaforos?)\b/.test(normalized) &&
      /\b(vermelho|amarelo|verde|fora da meta|dentro da meta|cumprid\w*|atingid\w*|como estamos|estado)\b/.test(normalized)) {
    return METRICS.painel_direccao;
  }

  if (!/\bpainel\b/.test(normalized)) {
    // Resultado do ano, abandono, cursos e vagas.
    const anual = annual.matchAnual(normalized);
    if (anual) return METRICS[anual];
    // Perguntas curtas que as palavras-chave genéricas («quantos alunos») apanhavam mal.
    if (/\b(alunos?|estudantes?) (activos?|ativos?)\b/.test(normalized)) return METRICS.alunos_ativos;
    if (/\balunos? (ha |existem |temos )?por professor\b|\bracio\b/.test(normalized)) return METRICS.capacidade_escolar;
    if (/\balunos?\b.*\b(por|em cada) classe\b/.test(normalized)) return METRICS.alunos_por_classe;
    if (/\b(reprovacao|aprovacao|negativas) por disciplina\b/.test(normalized)) return METRICS.media_por_disciplina;
    // Melhores alunos de uma classe NUM trimestre: indicador próprio, abaixo.
    const melhorNoTrimestre = /\b(melhor|melhores|top|ranking)\b/.test(normalized) && /\btrimestre\b/.test(normalized) && /\bclasse\b/.test(normalized);
    const novo = melhorNoTrimestre ? null : extra.matchExtra(normalized);
    if (novo) return METRICS[novo];
  }

  const institucional = institutional.matchInstitucional(normalized);
  if (institucional) return METRICS[institucional];

  // Perguntas sobre o melhor aluno de uma classe num trimestre têm um indicador próprio.
  if (/\b(melhor|melhores|top|ranking)\b/.test(normalized) &&
      /\b(aluno|alunos|estudante|estudantes)\b/.test(normalized) &&
      /\bclasse\b/.test(normalized) &&
      /\btrimestre\b/.test(normalized)) {
    return METRICS.melhor_aluno_classe;
  }

  // Um pedido explícito de resumo mantém o indicador institucional original.
  if (/\bresumo\s+executivo\b/.test(normalized)) return METRICS.resumo_executivo;

  // Evita que a expressão genérica "melhor aproveitamento" capture perguntas sobre docentes.
  if (/\b(professor|professores|docente|docentes)\b/.test(normalized) &&
      /(aproveitamento|desempenho|resultado|taxa|nota|melhor|pior)/.test(normalized)) {
    return METRICS.desempenho_por_professor;
  }

  // Investigações amplas usam o diagnóstico que cruza estrutura e resultados académicos.
  if (/\b(?:analisa|analise|investiga|investigacao|diagnostica|diagnostico)\b/.test(normalized) &&
      /\b(?:colegio|escola|instituicao|situacao geral|estado geral)\b/.test(normalized)) {
    return METRICS.diagnostico_integrado;
  }
  if (/\b(?:faz|faca|prepara)\s+(?:uma\s+)?analise\s+(?:geral|completa)\b/.test(normalized)) {
    return METRICS.diagnostico_integrado;
  }

  // Todas as perguntas sobre aproveitamento/desempenho de turmas devem usar
  // o motor que interpreta o período indicado na própria pergunta.
  if (/\bturmas?\b/.test(normalized) &&
      /(aproveitamento|desempenho|aprovacao|reprovacao|taxa|ranking|melhor|pior)/.test(normalized)) {
    return METRICS.aproveitamento_global;
  }

  for (const metric of Object.values(METRICS)) {
    const matched = metric.keywords.some((pattern) => {
      const normalizedPattern = new RegExp(
        pattern.source.normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
        pattern.flags.replace('g', '')
      );
      return pattern.test(String(question || '').toLocaleLowerCase('pt-PT')) ||
        normalizedPattern.test(normalized);
    });
    if (matched) return metric;
  }
  return null;
}

async function runMetric(metricId, question = '', options = {}) {
  const metric = METRICS[metricId];
  if (!metric) {
    const error = new Error('Indicador não suportado.');
    error.status = 404;
    throw error;
  }
  if (!analyticsDb.isConfigured()) {
    const error = new Error(
      'A ligação analítica (DB_ANALYTICS_*) ainda não está configurada. Sem dados verificados não é possível calcular indicadores.'
    );
    error.code = 'ANALYTICS_DB_NOT_CONFIGURED';
    error.status = 503;
    throw error;
  }

  const started = Date.now();
  const result = await metric.run(question, options);
  return {
    metric: {
      id: metric.id,
      name: metric.name,
      description: metric.description,
      formula: metric.formula,
      source: metric.source,
      period: result.period || metric.period,
    },
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    cards: result.cards || [],
    chart: result.chart || null,
    table: result.table || null,
    insufficientData: Boolean(result.insufficientData),
    individualData: Boolean(result.individualData),
    rowCount: Array.isArray(result.rows) ? result.rows.length : 0,
    insightData: result.insightData || null,
    extra: result.extra || null,
  };
}

module.exports = {
  METRICS,
  loadStudentAcademicMatrix,
  scopeOutcomes,
  listMetrics,
  matchMetric,
  runMetric,
  QUERY_TIMEOUT_MS,
};

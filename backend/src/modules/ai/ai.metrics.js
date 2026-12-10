/**
 * Catálogo de indicadores BI com SQL determinístico (somente leitura).
 * A IA interpreta resultados; não inventa valores.
 */
const analyticsDb = require('../../config/analyticsDatabase');

const QUERY_TIMEOUT_MS = 10000;

/**
 * Resultado trimestral por aluno/disciplina: só é completo com parcial e trimestral.
 * Pré-escolar–6.ª: 0–10 (aprovação >=5); 7.ª–13.ª: 0–20 (aprovação >=10).
 */
async function loadTrimestreOutcomes() {
  const [rows] = await analyticsDb.query({
    sql: `SELECT
            m.id AS matricula_id, m.aluno_id,
            t.id AS turma_id, t.nome AS turma, t.serie_classe AS classe,
            d.id AS disciplina_id, d.nome AS disciplina,
            CASE
              WHEN n.periodo IN ('1PP', '1PT') THEN 1
              WHEN n.periodo IN ('2PP', '2PT') THEN 2
              WHEN n.periodo IN ('3PP', '3PT') THEN 3
            END AS trimestre,
            MAX(CASE WHEN n.periodo IN ('1PP', '2PP', '3PP') THEN n.nota END) AS nota_parcial,
            MAX(CASE WHEN n.periodo IN ('1PT', '2PT', '3PT') THEN n.nota END) AS nota_trimestral,
            MAX(CASE WHEN n.periodo IN ('1PP', '2PP', '3PP') THEN n.professor_id END) AS professor_parcial_id,
            MAX(CASE WHEN n.periodo IN ('1PT', '2PT', '3PT') THEN n.professor_id END) AS professor_trimestral_id,
            MAX(CASE WHEN n.periodo IN ('1PP', '2PP', '3PP') THEN up.nome END) AS professor_parcial_nome,
            MAX(CASE WHEN n.periodo IN ('1PT', '2PT', '3PT') THEN up.nome END) AS professor_trimestral_nome,
            COUNT(*) AS lancamentos_registados
          FROM notas n
          INNER JOIN matriculas m ON m.id = n.matricula_id
          INNER JOIN turmas t ON t.id = m.turma_id
          INNER JOIN disciplinas d ON d.id = n.disciplina_id
          LEFT JOIN usuarios up ON up.id = n.professor_id
          WHERE t.serie_classe BETWEEN 0 AND 13
            AND n.periodo IN ('1PP', '1PT', '2PP', '2PT', '3PP', '3PT')
          GROUP BY m.id, m.aluno_id, t.id, t.nome, t.serie_classe,
                   d.id, d.nome,
                   CASE
                     WHEN n.periodo IN ('1PP', '1PT') THEN 1
                     WHEN n.periodo IN ('2PP', '2PT') THEN 2
                     WHEN n.periodo IN ('3PP', '3PT') THEN 3
                   END
          ORDER BY t.serie_classe, t.nome, d.nome, trimestre`,
    timeout: QUERY_TIMEOUT_MS,
  });
  return rows.map((row) => {
    const classe = Number(row.classe);
    const escalaMaxima = classe <= 6 ? 10 : 20;
    const notaParcial = row.nota_parcial == null ? null : Number(row.nota_parcial);
    const notaTrimestral = row.nota_trimestral == null ? null : Number(row.nota_trimestral);
    const completo = notaParcial != null && notaTrimestral != null;
    const media = completo ? Math.round(((notaParcial + notaTrimestral) / 2) * 10) / 10 : null;
    const minimo = escalaMaxima === 10 ? 5 : 10;
    const professorParcialId = row.professor_parcial_id == null ? null : Number(row.professor_parcial_id);
    const professorTrimestralId = row.professor_trimestral_id == null ? null : Number(row.professor_trimestral_id);
    const professorId = professorParcialId != null && professorParcialId === professorTrimestralId
      ? professorParcialId : null;
    return {
      ...row, classe, trimestre: Number(row.trimestre),
      nota_parcial: notaParcial, nota_trimestral: notaTrimestral,
      media_trimestral: media,
      media_percentual: media == null ? null : Math.round((media / escalaMaxima) * 10000) / 100,
      escala_maxima: escalaMaxima, completo,
      situacao: !completo ? 'incompleto' : (media >= minimo ? 'aprovado' : 'reprovado'),
      professor_id: professorId,
      professor_nome: professorId != null && row.professor_parcial_nome === row.professor_trimestral_nome
        ? row.professor_parcial_nome : null,
    };
  });
}
function percentagem(parte, total) {
  return total > 0 ? Math.round((parte / total) * 1000) / 10 : null;
}


const METRICS = Object.freeze({
  total_alunos: {
    id: 'total_alunos',
    name: 'Total de alunos registados',
    description: 'Número de registos na tabela alunos (ficha de aluno).',
    formula: 'COUNT(*) FROM alunos',
    source: 'alunos',
    period: 'actual (snapshot)',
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
    description: 'Alunos cuja conta de utilizador está activa (usuarios.ativo = 1).',
    formula: 'COUNT(*) FROM alunos a JOIN usuarios u ON u.id = a.usuario_id WHERE u.ativo = 1',
    source: 'alunos + usuarios',
    period: 'actual (snapshot)',
    chart: null,
    keywords: [/alunos?\s+activ/, /alunos?\s+ativ/, /quantos\s+alunos\s+est[aã]o\s+activ/, /estudantes?\s+activ/, /estudantes?\s+ativ/, /contas?\s+activas?\s+dos?\s+alunos/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT COUNT(*) AS total
              FROM alunos a
              INNER JOIN usuarios u ON u.id = a.usuario_id
              WHERE u.ativo = 1`,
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
    period: 'actual (snapshot)',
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
    period: 'actual (snapshot)',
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
    period: 'actual (snapshot)',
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
    period: 'actual (snapshot)',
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
    period: 'actual (snapshot)',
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
    period: 'actual (snapshot)',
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
    period: 'actual (snapshot)',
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

  aproveitamento_global: {
    id: 'aproveitamento_global',
    name: 'Aproveitamento global por turma',
    description: 'Considera um aluno aprovado apenas quando a média do período em cada disciplina analisada atinge o mínimo da sua classe. A média de cada disciplina é calculada a partir das médias trimestrais do período pedido.',
    formula: 'Média da disciplina no período = média das médias trimestrais seleccionadas; aluno aprovado = aprovado em todas as disciplinas; taxa = alunos aprovados em todas / alunos avaliáveis * 100.',
    source: 'notas + matriculas + turmas + disciplinas',
    period: 'definido pela pergunta: trimestre isolado, acumulado até ao trimestre indicado ou ano lectivo',
    chart: 'bar',
    keywords: [/aproveitamento\s+global/, /aprovados?\s+em\s+todas?\s+as?\s+disciplinas/, /reprovados?\s+em\s+alguma\s+disciplina/, /taxa\s+de\s+aprova/, /percentagem\s+de\s+aprova/, /desempenho\s+por\s+turma/, /aproveitamento\s+por\s+turma/, /comparar\s+turmas/, /compara[cç][aã]o\s+(?:anual|entre\s+turmas)/, /ranking\s+das?\s+turmas/, /aproveitamento\s+anual/, /turmas?.*alunos.*aprovad/, /melhor.*aproveitamento/, /qual\\s+turma.*(?:melhor|pior).*aproveitamento/, /turma.*(?:melhor|pior).*aproveitamento/],
    async run(question = '') {
      const normalized = normalizeQuestion(question);
      let trimestres = [1, 2, 3];
      let periodo = 'Ano lectivo (média dos três trimestres)';
      if (/ate\s+(?:ao\s+)?segundo\s+trimestre|ate\s+2\s*(?:o|º|°)?\s*trimestre/.test(normalized)) {
        trimestres = [1, 2]; periodo = 'Até ao 2.º trimestre (média dos dois primeiros trimestres)';
      } else if (/ate\s+(?:ao\s+)?terceiro\s+trimestre|ate\s+3\s*(?:o|º|°)?\s*trimestre/.test(normalized)) {
        trimestres = [1, 2, 3]; periodo = 'Até ao 3.º trimestre (média dos três trimestres)';
      } else {
        // A selecção do trimestre é feita pelas expressões explícitas abaixo.
        const named = normalized.match(/\b(primeiro|segundo|terceiro)\s+trimestre\b/);
        const numeric = normalized.match(/\b([123])\s*(?:º|o)?\s+trimestre\b/);
        const single = named ? ({ primeiro: 1, segundo: 2, terceiro: 3 })[named[1]] : (numeric ? Number(numeric[1]) : null);
        if (single) { trimestres = [single]; periodo = `${single}.º trimestre`; }
      }

      const outcomes = await loadTrimestreOutcomes();
      const disciplinasPorAluno = new Map();
      for (const item of outcomes) {
        if (!trimestres.includes(item.trimestre)) continue;
        const key = `${item.matricula_id}:${item.disciplina_id}`;
        if (!disciplinasPorAluno.has(key)) disciplinasPorAluno.set(key, {
          matricula_id: Number(item.matricula_id), aluno_id: Number(item.aluno_id),
          turma_id: Number(item.turma_id), turma: item.turma, classe: Number(item.classe),
          disciplina_id: Number(item.disciplina_id), disciplina: item.disciplina,
          resultados: new Map(),
        });
        disciplinasPorAluno.get(key).resultados.set(item.trimestre, item);
      }

      const alunos = new Map();
      for (const subject of disciplinasPorAluno.values()) {
        const complete = trimestres.every((term) => subject.resultados.get(term)?.completo);
        const grades = trimestres.map((term) => subject.resultados.get(term)?.media_trimestral);
        const media = complete ? grades.reduce((sum, value) => sum + Number(value), 0) / trimestres.length : null;
        const escala = subject.classe <= 6 ? 10 : 20;
        const minimo = escala === 10 ? 5 : 10;
        const approved = complete && media >= minimo;
        if (!alunos.has(subject.matricula_id)) alunos.set(subject.matricula_id, {
          matricula_id: subject.matricula_id, aluno_id: subject.aluno_id,
          turma_id: subject.turma_id, turma: subject.turma, classe: subject.classe,
          disciplinas: 0, completas: 0, incompletas: 0, aprovadas: 0, reprovadas: 0,
        });
        const student = alunos.get(subject.matricula_id);
        student.disciplinas += 1;
        if (!complete) student.incompletas += 1;
        else {
          student.completas += 1;
          if (approved) student.aprovadas += 1; else student.reprovadas += 1;
        }
      }

      const groups = new Map();
      for (const student of alunos.values()) {
        const key = student.turma_id;
        if (!groups.has(key)) groups.set(key, {
          turma_id: key, turma: student.turma,
          classe: student.classe, alunos_analisados: 0, aprovados_todas: 0,
          nao_aprovados_todas: 0, incompletos: 0,
        });
        const group = groups.get(key);
        if (student.incompletas > 0) { group.incompletos += 1; continue; }
        group.alunos_analisados += 1;
        if (student.disciplinas > 0 && student.aprovadas === student.disciplinas) group.aprovados_todas += 1;
        else group.nao_aprovados_todas += 1;
      }
      const rows = [...groups.values()].map((g) => ({
        ...g,
        taxa_aprovacao_global: percentagem(g.aprovados_todas, g.alunos_analisados),
        taxa_nao_aprovacao_global: percentagem(g.nao_aprovados_todas, g.alunos_analisados),
        etiqueta: `${g.turma} — ${periodo}`,
      })).sort((a, b) => (b.taxa_aprovacao_global ?? -1) - (a.taxa_aprovacao_global ?? -1));

      const total = rows.reduce((sum, row) => sum + row.alunos_analisados, 0);
      const passed = rows.reduce((sum, row) => sum + row.aprovados_todas, 0);
      const notPassed = rows.reduce((sum, row) => sum + row.nao_aprovados_todas, 0);
      const incomplete = rows.reduce((sum, row) => sum + row.incompletos, 0);
      const evaluable = rows.filter((row) => row.alunos_analisados > 0);
      return {
        cards: [
          { label: 'Período analisado', value: periodo },
          { label: 'Alunos avaliáveis', value: total },
          { label: 'Aprovados em todas as disciplinas', value: passed },
          { label: 'Não aprovados em todas as disciplinas', value: notPassed },
          { label: 'Alunos com avaliação incompleta', value: incomplete },
          { label: 'Taxa global de aprovação (%)', value: percentagem(passed, total) ?? 'Sem dados' },
        ],
        chart: { type: 'bar', title: `Alunos aprovados em todas as disciplinas por turma — ${periodo}`, dataKey: 'valor', nameKey: 'etiqueta',
          data: evaluable.map((row) => ({ etiqueta: row.turma, valor: row.taxa_aprovacao_global })) },
        table: { columns: [
          { key: 'turma', label: 'Turma' }, { key: 'classe', label: 'Classe' },
          { key: 'alunos_analisados', label: 'Alunos avaliáveis' }, { key: 'aprovados_todas', label: 'Aprovados em todas' },
          { key: 'nao_aprovados_todas', label: 'Não aprovados em todas' }, { key: 'incompletos', label: 'Incompletos' },
          { key: 'taxa_aprovacao_global', label: 'Aprovação global (%)' },
          { key: 'taxa_nao_aprovacao_global', label: 'Não aprovação global (%)' },
        ], rows },
        rows, period: periodo, insufficientData: total === 0,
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
    description: 'Agrega resultados apenas quando o mesmo professor lançou a parcial e a trimestral da mesma disciplina, aluno e trimestre. Não mede causalidade nem qualidade pedagógica individual.',
    formula: 'Média das duas avaliações por aluno/disciplina/trimestre; atribuição ao professor apenas quando os dois lançamentos têm o mesmo professor_id.',
    source: 'notas + usuarios + matriculas + turmas + disciplinas',
    period: 'resultados completos atribuíveis ao mesmo professor',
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
          { label: 'Professores analisados', value: rows.length },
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
    async run() {
      const outcomes = await loadTrimestreOutcomes();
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
        rows: outcomes, insufficientData: completos.length === 0,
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
    async run() {
      const outcomes = (await loadTrimestreOutcomes()).filter((i) => i.completo);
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
      return {
        chart: { type: 'bar', title: 'Média trimestral normalizada por disciplina (%)', dataKey: 'valor', nameKey: 'etiqueta',
          data: rows.map((r) => ({ etiqueta: r.etiqueta, valor: r.valor })) },
        table: { columns: [
          { key: 'etiqueta', label: 'Disciplina / trimestre' }, { key: 'trimestre', label: 'Trimestre' }, { key: 'valor', label: 'Média trimestral (%)' },
          { key: 'resultados', label: 'Resultados completos' }, { key: 'aprovados', label: 'Aprovados' },
          { key: 'reprovados', label: 'Reprovados' }, { key: 'taxa_aprovacao', label: 'Taxa de aprovação (%)' },
        ], rows },
        rows, insufficientData: rows.length === 0,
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
    period: 'snapshot institucional + resultados trimestrais completos',
    chart: 'bar',
    keywords: [/resumo\s+executivo/, /indicadores?\s+[uú]teis/, /tend[eê]ncias?/, /panorama/, /vis[aã]o\s+geral/, /vis[aã]o\s+global/, /situa[cç][aã]o\s+geral/, /estado\s+geral\s+do\s+col[eé]gio/, /como\s+est[aá]\s+o\s+col[eé]gio/, /relat[oó]rio\s+de\s+gest[aã]o/, /indicadores\s+da\s+escola/, /balan[cç]o\s+da\s+institui[cç][aã]o/, /faz\s+um\s+resumo\s+da\s+escola/],
    async run() {
      const [alunos, activos, professores, cursos, turmas, disciplinas, matriculas, inscricoes, outcomes] = await Promise.all([
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM alunos', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM alunos a INNER JOIN usuarios u ON u.id = a.usuario_id WHERE u.ativo = 1', timeout: QUERY_TIMEOUT_MS }),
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
  }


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

async function runMetric(metricId, question = '') {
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
  const result = await metric.run(question);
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
    rowCount: Array.isArray(result.rows) ? result.rows.length : 0,
  };
}

module.exports = {
  METRICS,
  listMetrics,
  matchMetric,
  runMetric,
  QUERY_TIMEOUT_MS,
};

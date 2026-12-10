/**
 * Catálogo de indicadores BI com SQL determinístico (somente leitura).
 * A IA interpreta resultados; não inventa valores.
 */
const analyticsDb = require('../../config/analyticsDatabase');

const QUERY_TIMEOUT_MS = 10000;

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
        sql: `SELECT CONCAT(t.serie_classe, 'ª classe') AS etiqueta,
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

  desempenho_por_turma: {
    id: 'desempenho_por_turma',
    name: 'Desempenho académico por turma',
    description: 'Compara o aproveitamento por turma através da média percentual normalizada para a escala da classe e da proporção de notas positivas.',
    formula: 'AVG(nota / escala_maxima * 100), notas positivas e negativas GROUP BY turma',
    source: 'notas + matriculas + turmas',
    period: 'todos os lançamentos disponíveis',
    chart: 'bar',
    keywords: [/desempenho\s+por\s+turma/, /aproveitamento\s+por\s+turma/, /turma\s+com\s+melhor\s+aproveitamento/, /turma\s+com\s+pior\s+aproveitamento/, /comparar\s+turmas/, /compara[cç][aã]o\s+entre\s+turmas/, /ranking\s+das?\s+turmas/, /qual\s+turma.*pior\s+aproveitamento/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT
                t.id AS turma_id,
                t.nome AS etiqueta,
                t.serie_classe AS classe,
                COUNT(*) AS lancamentos,
                ROUND(AVG(n.nota / CASE WHEN t.serie_classe BETWEEN 1 AND 6 THEN 10 ELSE 20 END * 100), 2) AS aproveitamento_percentual,
                SUM(
                  CASE
                    WHEN t.serie_classe BETWEEN 1 AND 6 AND n.nota >= 5 THEN 1
                    WHEN t.serie_classe BETWEEN 7 AND 13 AND n.nota >= 10 THEN 1
                    ELSE 0
                  END
                ) AS positivas,
                SUM(
                  CASE
                    WHEN t.serie_classe BETWEEN 1 AND 6 AND n.nota < 5 THEN 1
                    WHEN t.serie_classe BETWEEN 7 AND 13 AND n.nota < 10 THEN 1
                    ELSE 0
                  END
                ) AS negativas
              FROM notas n
              INNER JOIN matriculas m ON m.id = n.matricula_id
              INNER JOIN turmas t ON t.id = m.turma_id
              WHERE t.serie_classe BETWEEN 1 AND 13
              GROUP BY t.id, t.nome, t.serie_classe
              ORDER BY aproveitamento_percentual DESC, t.nome
              LIMIT 50`,
        timeout: QUERY_TIMEOUT_MS,
      });
      const data = rows.map((row) => ({
        etiqueta: String(row.etiqueta),
        valor: Number(row.aproveitamento_percentual) || 0,
      }));
      return {
        cards: rows.length
          ? [
              { label: 'Turmas analisadas', value: rows.length },
              { label: 'Melhor turma', value: String(rows[0].etiqueta) },
              { label: 'Melhor aproveitamento (%)', value: Number(rows[0].aproveitamento_percentual) || 0 },
              { label: 'Menor aproveitamento (%)', value: Number(rows[rows.length - 1].aproveitamento_percentual) || 0 },
            ]
          : [],
        chart: {
          type: 'bar',
          title: 'Aproveitamento percentual por turma',
          dataKey: 'valor',
          nameKey: 'etiqueta',
          data,
        },
        table: {
          columns: [
            { key: 'etiqueta', label: 'Turma' },
            { key: 'classe', label: 'Classe' },
            { key: 'lancamentos', label: 'Lançamentos' },
            { key: 'aproveitamento_percentual', label: 'Aproveitamento (%)' },
            { key: 'positivas', label: 'Notas positivas' },
            { key: 'negativas', label: 'Notas negativas' },
          ],
          rows: rows.map((row) => ({
            etiqueta: row.etiqueta,
            classe: Number(row.classe),
            lancamentos: Number(row.lancamentos) || 0,
            aproveitamento_percentual: Number(row.aproveitamento_percentual) || 0,
            positivas: Number(row.positivas) || 0,
            negativas: Number(row.negativas) || 0,
          })),
        },
        rows,
        insufficientData: rows.length === 0,
      };
    },
  },

  desempenho_por_professor: {
    id: 'desempenho_por_professor',
    name: 'Desempenho agregado por professor',
    description: 'Compara médias percentuais e notas positivas dos lançamentos associados a cada professor. Não mede causalidade nem qualidade pedagógica individual.',
    formula: 'AVG(nota / escala_maxima * 100), notas positivas e negativas GROUP BY notas.professor_id',
    source: 'notas + usuarios + matriculas + turmas',
    period: 'lançamentos com professor_id associado',
    chart: 'bar',
    keywords: [/desempenho\s+por\s+professor/, /aproveitamento\s+por\s+professor/, /professor\s+com\s+melhor\s+aproveitamento/, /professor\s+com\s+pior\s+aproveitamento/, /comparar\s+professores/, /compara[cç][aã]o\s+entre\s+professores/, /ranking\s+dos?\s+professores/, /resultados?\s+dos?\s+professores/, /qual\s+professor.*melhor\s+aproveitamento/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT
                u.id AS professor_id,
                u.nome AS etiqueta,
                COUNT(*) AS lancamentos,
                ROUND(AVG(n.nota / CASE WHEN t.serie_classe BETWEEN 1 AND 6 THEN 10 ELSE 20 END * 100), 2) AS aproveitamento_percentual,
                SUM(
                  CASE
                    WHEN t.serie_classe BETWEEN 1 AND 6 AND n.nota >= 5 THEN 1
                    WHEN t.serie_classe BETWEEN 7 AND 13 AND n.nota >= 10 THEN 1
                    ELSE 0
                  END
                ) AS positivas,
                SUM(
                  CASE
                    WHEN t.serie_classe BETWEEN 1 AND 6 AND n.nota < 5 THEN 1
                    WHEN t.serie_classe BETWEEN 7 AND 13 AND n.nota < 10 THEN 1
                    ELSE 0
                  END
                ) AS negativas
              FROM notas n
              INNER JOIN usuarios u ON u.id = n.professor_id
              INNER JOIN matriculas m ON m.id = n.matricula_id
              INNER JOIN turmas t ON t.id = m.turma_id
              WHERE u.role = 'professor' AND t.serie_classe BETWEEN 1 AND 13
              GROUP BY u.id, u.nome
              ORDER BY aproveitamento_percentual DESC, u.nome
              LIMIT 50`,
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: rows.length
          ? [
              { label: 'Professores analisados', value: rows.length },
              { label: 'Maior aproveitamento (%)', value: Number(rows[0].aproveitamento_percentual) || 0 },
              { label: 'Menor aproveitamento (%)', value: Number(rows[rows.length - 1].aproveitamento_percentual) || 0 },
            ]
          : [],
        chart: {
          type: 'bar',
          title: 'Aproveitamento percentual por professor',
          dataKey: 'valor',
          nameKey: 'etiqueta',
          data: rows.map((row) => ({
            etiqueta: String(row.etiqueta),
            valor: Number(row.aproveitamento_percentual) || 0,
          })),
        },
        table: {
          columns: [
            { key: 'etiqueta', label: 'Professor' },
            { key: 'lancamentos', label: 'Lançamentos atribuídos' },
            { key: 'aproveitamento_percentual', label: 'Aproveitamento (%)' },
            { key: 'positivas', label: 'Notas positivas' },
            { key: 'negativas', label: 'Notas negativas' },
          ],
          rows: rows.map((row) => ({
            etiqueta: row.etiqueta,
            lancamentos: Number(row.lancamentos) || 0,
            aproveitamento_percentual: Number(row.aproveitamento_percentual) || 0,
            positivas: Number(row.positivas) || 0,
            negativas: Number(row.negativas) || 0,
          })),
        },
        rows,
        insufficientData: rows.length === 0,
      };
    },
  },

  taxa_notas_positivas: {
    id: 'taxa_notas_positivas',
    name: 'Taxa de notas positivas (aproxima aprovação por lançamento)',
    description:
      'Percentagem de lançamentos de nota iguais ou superiores ao mínimo: ≥5 nas classes 1–6 e ≥10 nas classes 7–13. Não é a taxa final de aprovação do aluno na classe.',
    formula:
      'positivas / total * 100, com limiar conforme serie_classe da turma da matrícula',
    source: 'notas + matriculas + turmas',
    period: 'todos os lançamentos disponíveis',
    chart: 'pie',
    keywords: [/taxa\s+de\s+aprova/, /taxa\s+de\s+reprova/, /percentagem\s+de\s+aprova/, /notas?\s+positivas?/, /aproveitamento\s+global/, /percentual\s+de\s+notas\s+positivas/, /quantas\s+notas\s+negativas/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT
                COUNT(*) AS total,
                SUM(
                  CASE
                    WHEN t.serie_classe BETWEEN 1 AND 6 AND n.nota >= 5 THEN 1
                    WHEN t.serie_classe BETWEEN 7 AND 13 AND n.nota >= 10 THEN 1
                    ELSE 0
                  END
                ) AS positivas
              FROM notas n
              INNER JOIN matriculas m ON m.id = n.matricula_id
              INNER JOIN turmas t ON t.id = m.turma_id`,
        timeout: QUERY_TIMEOUT_MS,
      });
      const total = Number(rows[0]?.total) || 0;
      const positivas = Number(rows[0]?.positivas) || 0;
      const negativas = Math.max(0, total - positivas);
      const taxa = total > 0 ? Math.round((positivas / total) * 1000) / 10 : null;
      return {
        cards: [
          { label: 'Lançamentos de nota', value: total },
          { label: 'Notas positivas', value: positivas },
          { label: 'Notas negativas', value: negativas },
          {
            label: 'Taxa de notas positivas (%)',
            value: taxa == null ? 'Sem dados' : taxa,
          },
        ],
        chart: total > 0
          ? {
              type: 'pie',
              title: 'Notas positivas vs negativas',
              dataKey: 'valor',
              nameKey: 'etiqueta',
              data: [
                { etiqueta: 'Positivas', valor: positivas },
                { etiqueta: 'Negativas', valor: negativas },
              ],
            }
          : null,
        rows,
        insufficientData: total === 0,
      };
    },
  },

  media_por_disciplina: {
    id: 'media_por_disciplina',
    name: 'Média de aproveitamento por disciplina',
    description: 'Média aritmética das notas lançadas, agrupada por disciplina.',
    formula: 'AVG(nota) GROUP BY disciplina',
    source: 'notas + disciplinas',
    period: 'todos os lançamentos disponíveis',
    chart: 'bar',
    keywords: [/m[eé]dia.*disciplina/, /aproveitamento\s+por\s+disciplina/, /disciplinas?\s+com\s+maior\s+n[uú]mero\s+de\s+negativ/, /melhor\s+disciplina/, /pior\s+disciplina/, /disciplina\s+com\s+menor\s+m[eé]dia/, /disciplina\s+com\s+maior\s+m[eé]dia/, /m[eé]dia.*cadeira/, /cadeira.*m[eé]dia/, /cadeira.*mais\s+baixa/, /cadeira.*pior/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT d.nome AS etiqueta,
                     ROUND(AVG(n.nota), 2) AS valor,
                     COUNT(*) AS lancamentos,
                     SUM(
                       CASE
                         WHEN t.serie_classe BETWEEN 1 AND 6 AND n.nota < 5 THEN 1
                         WHEN t.serie_classe BETWEEN 7 AND 13 AND n.nota < 10 THEN 1
                         ELSE 0
                       END
                     ) AS negativas
              FROM notas n
              INNER JOIN disciplinas d ON d.id = n.disciplina_id
              INNER JOIN matriculas m ON m.id = n.matricula_id
              INNER JOIN turmas t ON t.id = m.turma_id
              GROUP BY d.id, d.nome
              ORDER BY valor ASC
              LIMIT 30`,
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        chart: {
          type: 'bar',
          title: 'Média de notas por disciplina',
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
            { key: 'valor', label: 'Média' },
            { key: 'lancamentos', label: 'Lançamentos' },
            { key: 'negativas', label: 'Negativas' },
          ],
          rows: rows.map((row) => ({
            etiqueta: row.etiqueta,
            valor: Number(row.valor) || 0,
            lancamentos: Number(row.lancamentos) || 0,
            negativas: Number(row.negativas) || 0,
          })),
        },
        rows,
        insufficientData: rows.length === 0,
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
    name: 'Actividade académica por período',
    description: 'Quantidade de lançamentos e média percentual normalizada por período (1PP…3PT), considerando a escala de cada classe.',
    formula: 'COUNT(*), AVG(nota / escala_maxima * 100) GROUP BY periodo FROM notas JOIN matriculas/turmas',
    source: 'notas + matriculas + turmas',
    period: 'todos os lançamentos disponíveis',
    chart: 'line',
    keywords: [/per[ií]odos?\s+com\s+maior/, /evolu[cç][aã]o.*desempenho/, /actividade\s+acad[eé]mica/, /atividade\s+acad[eé]mica/, /por\s+per[ií]odo/, /evolu[cç][aã]o\s+das?\s+notas/, /desempenho\s+ao\s+longo\s+do\s+ano/],
    async run() {
      const [rows] = await analyticsDb.query({
        sql: `SELECT n.periodo AS etiqueta,
                     COUNT(*) AS valor,
                     ROUND(AVG(n.nota / CASE WHEN t.serie_classe BETWEEN 1 AND 6 THEN 10 ELSE 20 END * 100), 2) AS media_percentual
              FROM notas n
              INNER JOIN matriculas m ON m.id = n.matricula_id
              INNER JOIN turmas t ON t.id = m.turma_id
              WHERE t.serie_classe BETWEEN 1 AND 13
              GROUP BY n.periodo
              ORDER BY FIELD(n.periodo, '1PP', '1PT', '2PP', '2PT', '3PP', '3PT')`,
        timeout: QUERY_TIMEOUT_MS,
      });
      return {
        cards: rows.length
          ? [
              { label: 'Períodos com registos', value: rows.length },
              { label: 'Melhor média percentual', value: Math.max(...rows.map((row) => Number(row.media_percentual) || 0)) },
              { label: 'Menor média percentual', value: Math.min(...rows.map((row) => Number(row.media_percentual) || 0)) },
            ]
          : [],
        chart: {
          type: 'line',
          title: 'Aproveitamento médio por período (%)',
          dataKey: 'media_percentual',
          nameKey: 'etiqueta',
          data: rows.map((row) => ({
            etiqueta: String(row.etiqueta),
            valor: Number(row.valor) || 0,
            media_percentual: Number(row.media_percentual) || 0,
          })),
        },
        table: {
          columns: [
            { key: 'etiqueta', label: 'Período' },
            { key: 'valor', label: 'Lançamentos' },
            { key: 'media_percentual', label: 'Média (%)' },
          ],
          rows: rows.map((row) => ({
            etiqueta: row.etiqueta,
            valor: Number(row.valor) || 0,
            media_percentual: Number(row.media_percentual) || 0,
          })),
        },
        rows,
        insufficientData: rows.length === 0,
      };
    },
  },

  resumo_executivo: {
    id: 'resumo_executivo',
    name: 'Resumo executivo',
    description: 'Indicadores-chave da instituição, incluindo estrutura escolar, matrículas e aproveitamento dos lançamentos de notas.',
    formula: 'Contagens de alunos, professores, cursos, turmas, disciplinas, matrículas e inscrições; notas positivas / total de lançamentos',
    source: 'alunos, usuarios, cursos, turmas, disciplinas, matriculas, inscricoes, notas',
    period: 'actual (snapshot) e todos os lançamentos de notas disponíveis',
    chart: 'bar',
    keywords: [/resumo\s+executivo/, /indicadores?\s+[uú]teis/, /tend[eê]ncias?/, /panorama/, /vis[aã]o\s+geral/, /vis[aã]o\s+global/, /situa[cç][aã]o\s+geral/, /estado\s+geral\s+do\s+col[eé]gio/, /como\s+est[aá]\s+o\s+col[eé]gio/, /relat[oó]rio\s+de\s+gest[aã]o/, /indicadores\s+da\s+escola/, /balan[cç]o\s+da\s+institui[cç][aã]o/, /faz\s+um\s+resumo\s+da\s+escola/],
    async run() {
      // mysql2 devolve [rows, fields]. Extraímos a primeira linha
      // de cada consulta; sem o segundo nível, recebíamos um array e
      // todos os indicadores eram convertidos incorrectamente em zero.
      const [
        [[alunos]],
        [[activos]],
        [[professores]],
        [[cursos]],
        [[turmas]],
        [[disciplinas]],
        [[matriculas]],
        [[inscricoes]],
        [[notas]],
      ] = await Promise.all([
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM alunos', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({
          sql: `SELECT COUNT(*) AS total FROM alunos a
                INNER JOIN usuarios u ON u.id = a.usuario_id WHERE u.ativo = 1`,
          timeout: QUERY_TIMEOUT_MS,
        }),
        analyticsDb.query({ sql: "SELECT COUNT(*) AS total FROM usuarios WHERE role = 'professor'", timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM cursos WHERE ativo = 1', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM turmas WHERE ativo = 1', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM disciplinas WHERE ativo = 1', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: "SELECT COUNT(*) AS total FROM matriculas WHERE status = 'ativa'", timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({ sql: 'SELECT COUNT(*) AS total FROM inscricoes', timeout: QUERY_TIMEOUT_MS }),
        analyticsDb.query({
          sql: `SELECT COUNT(*) AS total,
                       SUM(
                         CASE
                           WHEN t.serie_classe BETWEEN 1 AND 6 AND n.nota >= 5 THEN 1
                           WHEN t.serie_classe BETWEEN 7 AND 13 AND n.nota >= 10 THEN 1
                           ELSE 0
                         END
                       ) AS positivas
                FROM notas n
                INNER JOIN matriculas m ON m.id = n.matricula_id
                INNER JOIN turmas t ON t.id = m.turma_id`,
          timeout: QUERY_TIMEOUT_MS,
        }),
      ]);

      const totalNotas = Number(notas?.total) || 0;
      const notasPositivas = Number(notas?.positivas) || 0;
      const taxaNotasPositivas = totalNotas > 0
        ? Math.round((notasPositivas / totalNotas) * 1000) / 10
        : null;

      const data = [
        { etiqueta: 'Alunos registados', valor: Number(alunos?.total) || 0 },
        { etiqueta: 'Alunos activos', valor: Number(activos?.total) || 0 },
        { etiqueta: 'Professores', valor: Number(professores?.total) || 0 },
        { etiqueta: 'Cursos activos', valor: Number(cursos?.total) || 0 },
        { etiqueta: 'Turmas activas', valor: Number(turmas?.total) || 0 },
        { etiqueta: 'Disciplinas activas', valor: Number(disciplinas?.total) || 0 },
        { etiqueta: 'Matrículas activas', valor: Number(matriculas?.total) || 0 },
        { etiqueta: 'Inscrições', valor: Number(inscricoes?.total) || 0 },
      ];

      return {
        cards: [
          ...data.map((item) => ({ label: item.etiqueta, value: item.valor })),
          { label: 'Lançamentos de notas', value: totalNotas },
          { label: 'Notas positivas', value: notasPositivas },
          {
            label: 'Taxa de notas positivas (%)',
            value: taxaNotasPositivas == null ? 'Sem dados' : taxaNotasPositivas,
          },
        ],
        chart: {
          type: 'bar',
          title: 'Indicadores estruturais da instituição',
          dataKey: 'valor',
          nameKey: 'etiqueta',
          data,
        },
        rows: data,
        insufficientData: false,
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

async function runMetric(metricId) {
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
  const result = await metric.run();
  return {
    metric: {
      id: metric.id,
      name: metric.name,
      description: metric.description,
      formula: metric.formula,
      source: metric.source,
      period: metric.period,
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

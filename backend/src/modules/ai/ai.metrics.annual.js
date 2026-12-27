/**
 * Indicadores de resultado do ano e institucionais.
 *
 *  - resultados_finais: transição/retenção por turma, classe e curso, com as
 *    mesmas regras da pauta final (utils/pautaFinal → academicoRules), incluindo
 *    recurso, exame nacional e defesa. Quem ainda tem notas por lançar fica
 *    «incompleto», nunca «reprovado».
 *  - movimento_matriculas: matrículas activas, transferidas, anuladas e
 *    concluídas (abandono e transferências) por classe e curso.
 *  - comparacao_cursos: alunos, média, negativas, faltas e transição por curso.
 *  - ocupacao_vagas: vagas por classe/curso, matrículas activas e inscrições ao
 *    longo do ano.
 *
 * Só leitura (base analítica). Os cálculos são feitos aqui, no servidor.
 */
const { PERIODOS_VALIDOS } = require('../../utils/academicoRules');
const { calcularPautaFinal, categoriaResultado } = require('../../utils/pautaFinal');
const { situacaoAluno, extrairClasse, extrairTurma } = require('./ai.metrics.extra');
const decision = require('./ai.decision');

const r1 = (v) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10) / 10);
const pct = (parte, total) => (total > 0 ? r1((parte / total) * 100) : null);
const media = (vs) => (vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null);
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const SEM_CURSO = 'Ensino geral (sem curso)';
const PERIODOS_FINAIS = ['REC', 'EXN', 'DEF', 'CH2'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const ROTULOS = {
  aprovado: 'transita',
  aprovado_apos_recurso: 'transita (após recurso)',
  recurso: 'em recurso',
  reprovado: 'não transita',
  reprovado_apos_recurso: 'não transita (após recurso)',
  incompleto: 'incompleto (notas por lançar)',
};

/** Curso pedido na pergunta (pelo nome guardado), ou null. */
function extrairCurso(question, cursos) {
  const q = ` ${norm(question)} `;
  const ordenados = [...new Set(cursos.filter(Boolean))].sort((a, b) => b.length - a.length);
  return ordenados.find((c) => q.includes(` ${norm(c)} `)) || null;
}

function agrupamento(question, temTurma) {
  const n = norm(question);
  if (/\bpor curso\b|\bcursos\b/.test(n)) return 'curso';
  if (/\bpor classe\b|\bclasses\b/.test(n)) return 'classe';
  return temTurma ? 'aluno' : 'turma';
}

function contar(lista) {
  const c = { alunos: lista.length, transita: 0, nao_transita: 0, recurso: 0, incompleto: 0 };
  for (const a of lista) c[categoriaResultado(a.resultado)] += 1;
  c.decididos = c.transita + c.nao_transita;
  c.taxa_transicao = pct(c.transita, c.decididos);
  c.taxa_retencao = pct(c.nao_transita, c.decididos);
  return c;
}

function build({ analyticsDb, timeout, loadStudentAcademicMatrix }) {
  const query = (sql, values = []) => analyticsDb.query({ sql, timeout }, values).then(([rows]) => rows);

  async function tentar(sql, alternativa) {
    try {
      return await query(sql);
    } catch (err) {
      if (err.code === 'ER_NO_SUCH_TABLE') return [];
      if (alternativa && err.code === 'ER_BAD_FIELD_ERROR') return query(alternativa);
      throw err;
    }
  }

  /** Pauta final de todas as turmas activas (mesmas regras do ecrã da pauta). */
  async function carregarResultadosFinais() {
    const periodos = [...PERIODOS_VALIDOS, ...PERIODOS_FINAIS].map((p) => `'${p}'`).join(', ');
    const [turmas, disciplinas, alunos, notas, configs] = await Promise.all([
      query(`SELECT t.id, t.nome, t.serie_classe, t.curso_id, c.nome AS curso, t.ano_letivo
             FROM turmas t LEFT JOIN cursos c ON c.id = t.curso_id
             WHERE t.ativo = 1 ORDER BY t.serie_classe, t.nome`),
      tentar(
        `SELECT DISTINCT tp.turma_id, d.id, d.nome, d.disciplina_chave
         FROM turma_professores tp
         INNER JOIN disciplinas d ON d.id = tp.disciplina_id
         INNER JOIN turmas t ON t.id = tp.turma_id AND t.ativo = 1
         ORDER BY d.nome`,
        `SELECT DISTINCT tp.turma_id, d.id, d.nome, 0 AS disciplina_chave
         FROM turma_professores tp
         INNER JOIN disciplinas d ON d.id = tp.disciplina_id
         INNER JOIN turmas t ON t.id = tp.turma_id AND t.ativo = 1
         ORDER BY d.nome`
      ),
      query(`SELECT m.id AS matricula_id, m.turma_id, a.nome AS aluno_nome
             FROM matriculas m
             INNER JOIN alunos a ON a.id = m.aluno_id
             INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
             WHERE m.status = 'ativa'
             ORDER BY a.nome`),
      query(`SELECT n.matricula_id, n.disciplina_id, n.periodo, n.nota
             FROM notas n
             INNER JOIN matriculas m ON m.id = n.matricula_id AND m.status = 'ativa'
             INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
             WHERE n.periodo IN (${periodos})`),
      tentar('SELECT serie_classe, curso_id, exame_nacional, defesa_final FROM config_avaliacao'),
    ]);

    const configDe = (t) => configs.find((c) => Number(c.serie_classe) === Number(t.serie_classe) && t.curso_id != null && Number(c.curso_id) === Number(t.curso_id))
      || configs.find((c) => Number(c.serie_classe) === Number(t.serie_classe) && c.curso_id == null)
      || { exame_nacional: 0, defesa_final: 0 };

    const resultado = [];
    for (const t of turmas) {
      const disc = disciplinas.filter((d) => Number(d.turma_id) === Number(t.id));
      const als = alunos.filter((a) => Number(a.turma_id) === Number(t.id));
      if (!als.length) continue;
      const ids = new Set(als.map((a) => Number(a.matricula_id)));
      const daTurma = notas.filter((n) => ids.has(Number(n.matricula_id)));
      const pauta = disc.length
        ? calcularPautaFinal({
          serieClasse: t.serie_classe,
          config: configDe(t),
          disciplinas: disc,
          alunos: als,
          notasTrim: daTurma.filter((n) => PERIODOS_VALIDOS.includes(n.periodo)),
          notasRec: daTurma.filter((n) => n.periodo === 'REC'),
          notasFinais: daTurma.filter((n) => ['EXN', 'DEF', 'CH2'].includes(n.periodo)),
        })
        // Sem disciplinas atribuídas não há pauta: ninguém pode ser dado como reprovado.
        : als.map((a) => ({ matricula_id: a.matricula_id, aluno_nome: a.aluno_nome, resultado: 'incompleto', negativas: [], disciplinas_incompletas: [], motivo: 'Turma sem disciplinas atribuídas.' }));
      for (const p of pauta) {
        resultado.push({
          ...p,
          turma: t.nome,
          turma_id: t.id,
          classe: Number(t.serie_classe),
          curso: t.curso || SEM_CURSO,
          ano_letivo: t.ano_letivo,
        });
      }
    }
    return resultado;
  }

  return {
    resultados_finais: {
      id: 'resultados_finais',
      name: 'Resultados finais do ano (transição e retenção)',
      description: 'Quantos alunos transitam, ficam em recurso ou não transitam, por turma, classe ou curso, com as regras da pauta final. Alunos com notas por lançar ficam como incompletos.',
      formula: 'regras do Regulamento da Avaliação (as da pauta final): 1.ª–6.ª sem recurso; 7.ª–9.ª até 2 negativas → recurso (não com Língua Portuguesa e Matemática juntas); 10.ª–13.ª até 3 → recurso (não com Língua Portuguesa e disciplina nuclear); exame/defesa onde configurado; taxa de transição = transitam / (transitam + não transitam)',
      source: 'turmas, matriculas, turma_professores, disciplinas, notas, config_avaliacao',
      period: 'ano lectivo actual',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const todos = await carregarResultadosFinais();
        const classe = extrairClasse(question);
        const turma = extrairTurma(question, [...new Set(todos.map((a) => a.turma))]);
        const curso = extrairCurso(question, todos.map((a) => a.curso));
        const lista = todos.filter((a) => (classe === null || a.classe === classe) && (!turma || a.turma === turma) && (!curso || a.curso === curso));
        if (!lista.length) return { insufficientData: true, cards: [], rows: [] };

        const total = contar(lista);
        const por = agrupamento(question, !!turma);
        const ambito = [turma, classe !== null && !turma ? `${classe}.ª classe` : null, curso].filter(Boolean).join(' · ');

        const cards = [
          { label: 'Alunos', value: total.alunos },
          { label: 'Transitam', value: total.transita },
          { label: 'Em recurso', value: total.recurso },
          { label: 'Não transitam', value: total.nao_transita },
          { label: 'Incompletos (notas por lançar)', value: total.incompleto },
          { label: 'Taxa de transição dos já decididos (%)', value: total.taxa_transicao ?? '—' },
        ];

        if (por === 'aluno') {
          const rows = lista.map((a) => ({
            aluno: a.aluno_nome,
            resultado: ROTULOS[a.resultado] || a.resultado,
            negativas: a.negativas.map((n) => n.nome).join(', ') || '—',
            motivo: a.motivo,
          }));
          return {
            period: ambito ? `${ambito} · ano lectivo actual` : 'ano lectivo actual',
            individualData: true,
            cards,
            chart: { type: 'bar', title: 'Resultado do ano', dataKey: 'valor', nameKey: 'etiqueta', data: [
              { etiqueta: 'Transitam', valor: total.transita }, { etiqueta: 'Recurso', valor: total.recurso },
              { etiqueta: 'Não transitam', valor: total.nao_transita }, { etiqueta: 'Incompletos', valor: total.incompleto }] },
            table: { columns: [{ key: 'aluno', label: 'Aluno' }, { key: 'resultado', label: 'Resultado' }, { key: 'negativas', label: 'Negativas' }, { key: 'motivo', label: 'Motivo' }], rows },
            rows,
            extra: { totais: total },
          };
        }

        const chaveGrupo = por === 'curso' ? (a) => a.curso : por === 'classe' ? (a) => `${a.classe}.ª classe` : (a) => a.turma;
        const grupos = new Map();
        for (const a of lista) {
          const k = chaveGrupo(a);
          if (!grupos.has(k)) grupos.set(k, []);
          grupos.get(k).push(a);
        }
        const rotulo = { curso: 'Curso', classe: 'Classe', turma: 'Turma' }[por];
        const rows = [...grupos.entries()].map(([grupo, als]) => ({ grupo, ...contar(als) }));
        return {
          period: ambito ? `${ambito} · ano lectivo actual` : 'ano lectivo actual',
          cards,
          chart: { type: 'bar', title: `Taxa de transição por ${rotulo.toLowerCase()} (%)`, dataKey: 'valor', nameKey: 'etiqueta',
            data: rows.filter((r) => r.taxa_transicao != null).map((r) => ({ etiqueta: r.grupo, valor: r.taxa_transicao })) },
          table: {
            columns: [
              { key: 'grupo', label: rotulo }, { key: 'alunos', label: 'Alunos' }, { key: 'transita', label: 'Transitam' },
              { key: 'recurso', label: 'Recurso' }, { key: 'nao_transita', label: 'Não transitam' },
              { key: 'incompleto', label: 'Incompletos' }, { key: 'taxa_transicao', label: 'Transição (%)' },
            ],
            rows,
          },
          rows,
          extra: { totais: total },
        };
      },
    },

    movimento_matriculas: {
      id: 'movimento_matriculas',
      name: 'Abandono e transferências',
      description: 'Matrículas activas, transferidas, anuladas (abandono ou cancelamento) e concluídas no ano lectivo, por classe e curso.',
      formula: 'taxa de abandono = matrículas anuladas / matrículas do ano; taxa de transferência = transferidas / matrículas do ano (o sistema não distingue abandono de anulação administrativa)',
      source: 'matriculas, turmas, cursos',
      period: 'ano lectivo mais recente',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const linhas = await query(
          `SELECT m.ano_letivo, m.status, t.serie_classe AS classe, c.nome AS curso, COUNT(*) AS n
           FROM matriculas m
           INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
           LEFT JOIN cursos c ON c.id = t.curso_id
           GROUP BY m.ano_letivo, m.status, t.serie_classe, c.nome`
        );
        if (!linhas.length) return { insufficientData: true, cards: [], rows: [] };
        const ano = Math.max(...linhas.map((l) => Number(l.ano_letivo)));
        const classe = extrairClasse(question);
        const doAno = linhas.filter((l) => Number(l.ano_letivo) === ano && (classe === null || Number(l.classe) === classe));
        const soma = (ls, st) => ls.filter((l) => !st || l.status === st).reduce((s, l) => s + Number(l.n), 0);
        const total = soma(doAno);
        const porCurso = /\bpor curso\b|\bcursos\b/.test(norm(question));
        const grupos = new Map();
        for (const l of doAno) {
          const k = porCurso ? (l.curso || SEM_CURSO) : `${l.classe}.ª classe`;
          if (!grupos.has(k)) grupos.set(k, []);
          grupos.get(k).push(l);
        }
        const rows = [...grupos.entries()].map(([grupo, ls]) => {
          const t = soma(ls);
          return {
            grupo, matriculas: t, activas: soma(ls, 'ativa'), transferidas: soma(ls, 'transferida'),
            anuladas: soma(ls, 'cancelada'), concluidas: soma(ls, 'concluida'),
            taxa_abandono: pct(soma(ls, 'cancelada'), t), taxa_transferencia: pct(soma(ls, 'transferida'), t),
          };
        });
        const anos = [...new Set(linhas.map((l) => Number(l.ano_letivo)))].sort();
        const historico = anos.map((a) => {
          const ls = linhas.filter((l) => Number(l.ano_letivo) === a);
          return { etiqueta: String(a), valor: pct(soma(ls, 'cancelada'), soma(ls)) };
        });
        return {
          period: `${classe !== null ? `${classe}.ª classe · ` : ''}ano lectivo ${ano}`,
          cards: [
            { label: 'Matrículas no ano', value: total },
            { label: 'Activas', value: soma(doAno, 'ativa') },
            { label: 'Transferidas', value: soma(doAno, 'transferida') },
            { label: 'Anuladas (abandono)', value: soma(doAno, 'cancelada') },
            { label: 'Taxa de abandono (%)', value: pct(soma(doAno, 'cancelada'), total) ?? 0 },
            { label: 'Taxa de transferência (%)', value: pct(soma(doAno, 'transferida'), total) ?? 0 },
          ],
          chart: historico.length > 1
            ? { type: 'line', title: 'Taxa de abandono por ano lectivo (%)', dataKey: 'valor', nameKey: 'etiqueta', data: historico }
            : { type: 'bar', title: `Matrículas anuladas por ${porCurso ? 'curso' : 'classe'}`, dataKey: 'valor', nameKey: 'etiqueta', data: rows.map((r) => ({ etiqueta: r.grupo, valor: r.anuladas })) },
          table: {
            columns: [
              { key: 'grupo', label: porCurso ? 'Curso' : 'Classe' }, { key: 'matriculas', label: 'Matrículas' },
              { key: 'activas', label: 'Activas' }, { key: 'transferidas', label: 'Transferidas' },
              { key: 'anuladas', label: 'Anuladas' }, { key: 'concluidas', label: 'Concluídas' },
              { key: 'taxa_abandono', label: 'Abandono (%)' }, { key: 'taxa_transferencia', label: 'Transferência (%)' },
            ],
            rows,
          },
          rows,
        };
      },
    },

    comparacao_cursos: {
      id: 'comparacao_cursos',
      name: 'Comparação entre cursos',
      description: 'Para cada curso (e o ensino geral): alunos activos, média oficial, alunos com negativas, faltas por aluno e taxa de transição.',
      formula: 'média = média das médias oficiais dos alunos (trimestres fechados, % da escala); negativas na média actual; faltas por aluno = faltas do ano / alunos activos; transição como em «resultados finais»',
      source: 'matriculas, turmas, cursos, notas, faltas, turma_professores',
      period: 'ano lectivo actual',
      chart: 'bar',
      keywords: [],
      async run() {
        const [matrix, resultados, faltas] = await Promise.all([
          loadStudentAcademicMatrix(),
          carregarResultadosFinais(),
          query(`SELECT c.nome AS curso, COUNT(f.id) AS faltas
                 FROM faltas f
                 INNER JOIN matriculas m ON m.id = f.matricula_id AND m.status = 'ativa'
                 INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
                 LEFT JOIN cursos c ON c.id = t.curso_id
                 GROUP BY c.nome`),
        ]);
        if (!matrix.length) return { insufficientData: true, cards: [], rows: [] };
        const cursos = new Map();
        for (const s of matrix) {
          const k = s.curso || SEM_CURSO;
          if (!cursos.has(k)) cursos.set(k, []);
          cursos.get(k).push(s);
        }
        const rows = [...cursos.entries()].map(([curso, alunos]) => {
          const situacoes = alunos.map((s) => situacaoAluno(s)).filter((x) => x.avaliadas > 0);
          const medias = situacoes.map((x) => x.media_pct).filter((v) => v != null);
          const comNegativas = alunos.filter((s) => (s.disciplinas || []).some((d) => { const m = decision.mediaActual(d); return m != null && m < (Number(s.classe) <= 6 ? 5 : 10); })).length;
          const f = faltas.find((x) => (x.curso || SEM_CURSO) === curso);
          const fin = contar(resultados.filter((r) => r.curso === curso));
          return {
            curso,
            alunos: alunos.length,
            media_pct: r1(media(medias)),
            com_negativas_pct: pct(comNegativas, alunos.length),
            faltas_por_aluno: r1(f ? Number(f.faltas) / alunos.length : 0),
            taxa_transicao: fin.taxa_transicao,
            decididos: fin.decididos,
          };
        }).sort((a, b) => (b.media_pct ?? -1) - (a.media_pct ?? -1));
        const melhor = rows.find((r) => r.media_pct != null);
        return {
          cards: [
            { label: 'Cursos comparados', value: rows.length },
            { label: 'Melhor média', value: melhor ? `${melhor.curso} (${melhor.media_pct} %)` : '—' },
            { label: 'Mais alunos com negativas', value: (() => { const r = [...rows].sort((a, b) => (b.com_negativas_pct ?? -1) - (a.com_negativas_pct ?? -1))[0]; return r ? `${r.curso} (${r.com_negativas_pct} %)` : '—'; })() },
          ],
          chart: { type: 'bar', title: 'Média por curso (% da escala)', dataKey: 'valor', nameKey: 'etiqueta', data: rows.filter((r) => r.media_pct != null).map((r) => ({ etiqueta: r.curso, valor: r.media_pct })) },
          table: {
            columns: [
              { key: 'curso', label: 'Curso' }, { key: 'alunos', label: 'Alunos' }, { key: 'media_pct', label: 'Média (% escala)' },
              { key: 'com_negativas_pct', label: 'Com negativas (%)' }, { key: 'faltas_por_aluno', label: 'Faltas por aluno' },
              { key: 'taxa_transicao', label: 'Transição (%)' },
            ],
            rows,
          },
          rows,
        };
      },
    },

    alunos_negativa_disciplina: {
      id: 'alunos_negativa_disciplina',
      name: 'Alunos com negativa numa disciplina',
      description: 'Alunos com média actual abaixo do mínimo numa disciplina, por turma ou classe.',
      formula: 'média actual = média das médias trimestrais já lançadas; negativa = abaixo de 5 (0–10) ou de 10 (0–20)',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'ano lectivo actual',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const matrix = await loadStudentAcademicMatrix();
        const q = ` ${norm(question)} `;
        const nomes = [...new Set(matrix.flatMap((s) => (s.disciplinas || []).map((d) => d.disciplina)))]
          .sort((a, b) => b.length - a.length);
        const disciplina = nomes.find((d) => q.includes(` ${norm(d)} `));
        if (!disciplina) return { insufficientData: true, cards: [], rows: [], extra: { precisa: 'Indique a disciplina, por exemplo: «alunos com negativa a Matemática na 9.ª A».' } };
        const classe = extrairClasse(question);
        const turma = extrairTurma(question, [...new Set(matrix.map((s) => s.turma))]);
        const rows = [];
        let avaliados = 0;
        for (const s of matrix) {
          if ((classe !== null && Number(s.classe) !== classe) || (turma && s.turma !== turma)) continue;
          const d = (s.disciplinas || []).find((x) => x.disciplina === disciplina);
          if (!d) continue;
          const m = decision.mediaActual(d);
          if (m == null) continue;
          avaliados += 1;
          const minimo = Number(s.classe) <= 6 ? 5 : 10;
          if (m < minimo) rows.push({ aluno: s.aluno, turma: s.turma, media: r1(m), escala: `0–${minimo * 2}` });
        }
        rows.sort((a, b) => a.media - b.media);
        const ambito = [turma, classe !== null && !turma ? `${classe}.ª classe` : null].filter(Boolean).join(' · ');
        return {
          period: `${disciplina}${ambito ? ` · ${ambito}` : ''} · ano lectivo actual`,
          individualData: true,
          cards: [
            { label: 'Alunos avaliados', value: avaliados },
            { label: `Com negativa a ${disciplina}`, value: rows.length },
            { label: 'Com negativa (%)', value: pct(rows.length, avaliados) ?? 0 },
          ],
          chart: { type: 'bar', title: `Média actual a ${disciplina}`, dataKey: 'valor', nameKey: 'etiqueta', data: rows.map((r) => ({ etiqueta: r.aluno, valor: r.media })) },
          table: { columns: [{ key: 'aluno', label: 'Aluno' }, { key: 'turma', label: 'Turma' }, { key: 'media', label: 'Média actual' }, { key: 'escala', label: 'Escala' }], rows },
          rows,
          extra: { disciplina },
        };
      },
    },

    seguimento_decisoes: {
      id: 'seguimento_decisoes',
      name: 'Efeito dos alertas enviados',
      description: 'Para cada alerta enviado aos professores e coordenadores, o valor de partida e o de hoje (alunos com negativas ou notas por lançar).',
      formula: 'resolvido = valor de hoje 0; a melhorar = desceu; sem alteração = igual; piorou = subiu',
      source: 'notificações enviadas, alunos em risco, lançamento de notas',
      period: 'alertas dos últimos 60 dias',
      chart: 'bar',
      keywords: [],
      async run() {
        const info = await require('./ai.alerts').seguimento();
        if (!info.decisoes || !info.decisoes.length) {
          return { insufficientData: true, cards: [], rows: [], extra: { precisa: 'Ainda não foram enviados alertas: não há decisões para acompanhar. Os alertas preparam-se no painel da direcção (Dashboard).' } };
        }
        const r = info.resumo;
        const rows = info.decisoes.map((d) => ({ destinatario: d.destinatario, alerta: d.tipo === 'notas' ? 'Notas por lançar' : 'Alunos com negativas', antes: d.valor_inicial, hoje: d.valor_actual ?? '—', estado: d.estado }));
        // Impacto nos alunos (fotografia no envio vs. hoje, abrangidos vs. restantes).
        let impacto = null;
        try { impacto = await require('./ai.impacto').impactoDecisoes(); } catch (e) { impacto = null; }
        const g = impacto && impacto.global;
        const cardsImpacto = g && g.tratados ? [
          { label: 'Média dos alunos abrangidos (antes → hoje, %)', value: `${Number(g.tratados.media_antes_pct).toLocaleString('pt-PT')} → ${Number(g.tratados.media_agora_pct).toLocaleString('pt-PT')}` },
          { label: 'Alunos abrangidos que deixaram de ter negativas', value: `${g.tratados.recuperaram} de ${g.tratados.com_negativas_antes}` },
          ...(g.referencia ? [{ label: 'Variação dos restantes alunos (pp)', value: g.referencia.variacao_pp }] : []),
          ...(g.efeito_estimado_pp !== null ? [{ label: 'Diferença face aos restantes (pp)', value: g.efeito_estimado_pp }] : []),
        ] : [];
        return {
          cards: [
            ...cardsImpacto,
            { label: 'Alertas acompanhados', value: r.total },
            { label: 'Resolvidos', value: r.resolvidos },
            { label: 'A melhorar', value: r.a_melhorar },
            { label: 'Sem alteração', value: r.sem_alteracao },
            { label: 'Pioraram', value: r.piorou },
          ],
          extra: impacto ? { impacto: { global: impacto.global, nota: impacto.nota } } : null,
          chart: { type: 'bar', title: 'Resultado dos alertas', dataKey: 'valor', nameKey: 'etiqueta', data: [
            { etiqueta: 'Resolvidos', valor: r.resolvidos }, { etiqueta: 'A melhorar', valor: r.a_melhorar },
            { etiqueta: 'Sem alteração', valor: r.sem_alteracao }, { etiqueta: 'Pioraram', valor: r.piorou }] },
          table: { columns: [{ key: 'destinatario', label: 'Destinatário' }, { key: 'alerta', label: 'Alerta' }, { key: 'antes', label: 'Antes' }, { key: 'hoje', label: 'Hoje' }, { key: 'estado', label: 'Resultado' }], rows },
          rows,
        };
      },
    },

    dados_inexistentes: {
      id: 'dados_inexistentes',
      name: 'Informação que o sistema não regista',
      description: 'Perguntas sobre dados que não existem no sistema (propinas e pagamentos, aniversários, presenças por aula).',
      formula: '—',
      source: '—',
      period: '—',
      chart: null,
      keywords: [],
      async run(question) {
        const n = norm(question);
        const o = /propina|pagament|divida|mensalidad|receita|financ/.test(n) ? 'propinas, pagamentos ou dívidas (não há módulo financeiro)'
          : /aniversari|fazem anos/.test(n) ? 'aniversários (o BI não lista datas de nascimento)'
            : 'presenças em cada prova ou aula (só se registam as notas e as faltas)';
        return { insufficientData: true, cards: [], rows: [], extra: { precisa: `O sistema não regista ${o}, por isso não posso calcular este indicador. Não interprete a falta de dados como zero.` } };
      },
    },

    ocupacao_vagas: {
      id: 'ocupacao_vagas',
      name: 'Ocupação das vagas',
      description: 'Vagas por classe e curso, matrículas activas e taxa de ocupação; inscrições recebidas e aprovadas mês a mês ao longo do ano.',
      formula: 'ocupação = matrículas activas da classe/curso / vagas totais registadas na série; inscrições por mês da data de inscrição',
      source: 'series, matriculas, turmas, cursos, inscricoes',
      period: 'ano lectivo mais recente',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const series = await query('SELECT id, nome, ordem, curso, vagas_total, ano_letivo FROM series WHERE ativo = 1');
        if (!series.length) return { insufficientData: true, cards: [], rows: [] };
        const ano = Math.max(...series.map((s) => Number(s.ano_letivo)));
        const doAno = series.filter((s) => Number(s.ano_letivo) === ano);
        const [ocupadas, inscricoes] = await Promise.all([
          query(`SELECT t.serie_classe AS classe, c.nome AS curso, COUNT(*) AS n
                 FROM matriculas m
                 INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
                 LEFT JOIN cursos c ON c.id = t.curso_id
                 WHERE m.status = 'ativa'
                 GROUP BY t.serie_classe, c.nome`),
          query(`SELECT MONTH(i.data_inscricao) AS mes, i.status, COUNT(*) AS n
                 FROM inscricoes i WHERE i.ano_letivo = ?
                 GROUP BY MONTH(i.data_inscricao), i.status`, [ano]),
        ]);
        const classe = extrairClasse(question);
        const rows = doAno
          .filter((s) => classe === null || Number(s.ordem) === classe)
          .map((s) => {
            const occ = ocupadas
              .filter((o) => Number(o.classe) === Number(s.ordem) && norm(o.curso) === norm(s.curso))
              .reduce((t, o) => t + Number(o.n), 0);
            return { serie: s.nome, vagas: Number(s.vagas_total), matriculados: occ, livres: Math.max(0, Number(s.vagas_total) - occ), ocupacao_pct: pct(occ, Number(s.vagas_total)) };
          })
          .sort((a, b) => (b.ocupacao_pct ?? 0) - (a.ocupacao_pct ?? 0));
        const vagas = rows.reduce((t, r) => t + r.vagas, 0);
        const matriculados = rows.reduce((t, r) => t + r.matriculados, 0);
        const meses = [...new Set(inscricoes.map((i) => Number(i.mes)))].sort((a, b) => a - b);
        const porMes = meses.map((m) => ({
          etiqueta: MESES[m - 1],
          recebidas: inscricoes.filter((i) => Number(i.mes) === m).reduce((t, i) => t + Number(i.n), 0),
          aprovadas: inscricoes.filter((i) => Number(i.mes) === m && i.status === 'aprovada').reduce((t, i) => t + Number(i.n), 0),
        }));
        return {
          period: `ano lectivo ${ano}`,
          cards: [
            { label: 'Vagas totais', value: vagas },
            { label: 'Matrículas activas', value: matriculados },
            { label: 'Ocupação (%)', value: pct(matriculados, vagas) ?? 0 },
            { label: 'Séries sem vagas livres', value: rows.filter((r) => r.livres === 0).length },
          ],
          chart: porMes.length > 1
            ? { type: 'line', title: 'Inscrições recebidas por mês', dataKey: 'valor', nameKey: 'etiqueta', data: porMes.map((p) => ({ etiqueta: p.etiqueta, valor: p.recebidas })) }
            : { type: 'bar', title: 'Ocupação por série (%)', dataKey: 'valor', nameKey: 'etiqueta', data: rows.map((r) => ({ etiqueta: r.serie, valor: r.ocupacao_pct })) },
          table: {
            columns: [
              { key: 'serie', label: 'Série' }, { key: 'vagas', label: 'Vagas' }, { key: 'matriculados', label: 'Matriculados' },
              { key: 'livres', label: 'Livres' }, { key: 'ocupacao_pct', label: 'Ocupação (%)' },
            ],
            rows,
          },
          rows,
          extra: { inscricoesPorMes: porMes },
        };
      },
    },
  };
}

function matchAnual(n) {
  if (/\b(propinas?|pagamentos?|dividas?|mensalidades?|receitas?|fazem anos|aniversarios?|faltaram (a|as) (prova|provas|teste|testes))\b/.test(n)) return 'dados_inexistentes';
  if (/\b(alertas?|decisoes)\b/.test(n) && /\b(efeito|impacto|resultado|resultaram|melhor\w*|seguimento|funcion\w*)\b/.test(n)) return 'seguimento_decisoes';
  if (/\b(alunos?|quais|quem)\b/.test(n) && /\bnegativas? (a|em|de|na) [a-z]/.test(n) && !/\b(mais negativas|numero de negativas)\b/.test(n)) return 'alunos_negativa_disciplina';
  if (/\b(transitam|transitaram|transicao|transitar|retencao|retidos|reprovam o ano|passam de classe|passaram de classe|resultados? finais?|resultado do ano|aprovados no ano|situacao final|quantos (alunos )?(passam|reprovam|ficam em recurso)|em recurso)\b/.test(n)) return 'resultados_finais';
  if (/\b(abandono|abandonaram|desistencias?|desistiram|transferencias?|transferidos|matriculas anuladas|anulacoes)\b/.test(n)) return 'movimento_matriculas';
  if (/\bcursos?\b/.test(n) && /\b(compar\w*|entre cursos|melhor curso|pior curso|cada curso|por curso)\b/.test(n) && !/\b(inscric|alunos por curso|distribu)/.test(n)) return 'comparacao_cursos';
  if (/\b(vagas|ocupacao|lotacao|lugares disponiveis)\b/.test(n)) return 'ocupacao_vagas';
  return null;
}

module.exports = { build, matchAnual, extrairCurso, contar };

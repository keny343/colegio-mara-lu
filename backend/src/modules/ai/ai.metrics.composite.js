/**
 * BI — Fase 4: análise combinada.
 *
 * Composições sobre as métricas existentes (não há motor paralelo): cada
 * composição chama outras métricas do catálogo, cruza os resultados pelas
 * relações reais (turma, disciplina, professor atribuído) e devolve um
 * resultado no mesmo formato (cartões, gráfico, tabela, linhas).
 */
const extra = require('./ai.metrics.extra');

const r1 = (v) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10) / 10);
const fmt = (v) => (typeof v === 'number' ? v.toLocaleString('pt-PT', { maximumFractionDigits: 1 }) : v);

function build({ metrics, loadStudentAcademicMatrix }) {
  const run = async (id, q = '') => {
    try {
      return await metrics[id].run(q);
    } catch (error) {
      return { erro: error.code || error.message, cards: [], rows: [] };
    }
  };

  return {
    turmas_e_disciplinas: {
      id: 'turmas_e_disciplinas',
      name: 'Turmas com pior desempenho e disciplinas que contribuem',
      description: 'Identifica as turmas com média mais baixa e, em cada uma, as disciplinas com mais alunos negativos.',
      formula: 'ranking das turmas pela média oficial (trimestres fechados); em cada turma, alunos com média negativa por disciplina',
      source: 'matriculas, turmas, notas, currículo da turma',
      period: 'trimestres fechados do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run(question) {
        const classe = extra.extrairClasse(question);
        const ranking = await run('ranking_turmas', `piores turmas${classe !== null ? ` da ${classe}.ª classe` : ''}`);
        if (ranking.insufficientData || !(ranking.rows || []).length) return { insufficientData: true, cards: [], rows: [] };
        const piores = ranking.rows.slice(0, Math.min(3, ranking.rows.length));
        const matrix = await loadStudentAcademicMatrix();
        const linhas = [];
        for (const t of piores) {
          const alunos = matrix.filter((s) => s.turma === t.turma).map((s) => extra.situacaoAluno(s));
          const porDisc = new Map();
          for (const a of alunos) for (const d of a.negativas) porDisc.set(d.disciplina, (porDisc.get(d.disciplina) || 0) + 1);
          const top = [...porDisc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
          linhas.push({
            turma: t.turma, media_pct: t.media_pct, com_negativas: t.com_negativas, alunos: t.alunos,
            disciplinas: top.map(([d, n]) => `${d} (${n} aluno(s))`).join(', ') || '—',
            principal: top[0] ? top[0][0] : null,
          });
        }
        return {
          period: classe !== null ? `${classe}.ª classe · trimestres fechados` : undefined,
          cards: [
            { label: 'Turma com média mais baixa', value: linhas[0].turma },
            { label: 'Média (% da escala)', value: linhas[0].media_pct },
            { label: 'Disciplina que mais pesa', value: linhas[0].principal || '—' },
          ],
          chart: { type: 'bar', title: 'Média das turmas com pior desempenho (% da escala)', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.map((l) => ({ etiqueta: l.turma, valor: l.media_pct })) },
          table: { columns: [{ key: 'turma', label: 'Turma' }, { key: 'media_pct', label: 'Média (% escala)' }, { key: 'com_negativas', label: 'Alunos com negativas' }, { key: 'disciplinas', label: 'Disciplinas com mais negativas' }], rows: linhas },
          rows: linhas,
        };
      },
    },

    professores_pendentes_e_turmas: {
      id: 'professores_pendentes_e_turmas',
      name: 'Professores com notas pendentes e turmas com baixo aproveitamento',
      description: 'Cruza os professores com notas por lançar com o aproveitamento das turmas em que leccionam (pela atribuição real).',
      formula: 'notas em falta por professor (lançamentos) × média e alunos com negativas das turmas atribuídas a esse professor',
      source: 'turma_professores, notas, matriculas, turmas',
      period: 'situação actual do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run() {
        const [lanc, ranking] = await Promise.all([run('lancamento_notas'), run('ranking_turmas', 'piores turmas')]);
        const turmas = new Map((ranking.rows || []).map((t) => [t.turma, t]));
        // Média da escola ponderada pelo número de alunos de cada turma.
        const totalAlunos = (ranking.rows || []).reduce((s, t) => s + t.alunos, 0);
        const mediaEscola = totalAlunos ? ranking.rows.reduce((s, t) => s + t.media_pct * t.alunos, 0) / totalAlunos : null;
        const porProf = new Map();
        for (const l of lanc.rows || []) {
          const p = porProf.get(l.professor) || { professor: l.professor, em_falta: 0, turmas: new Set() };
          p.em_falta += l.em_falta;
          p.turmas.add(l.turma);
          porProf.set(l.professor, p);
        }
        const linhas = [...porProf.values()].map((p) => {
          const ts = [...p.turmas].map((t) => turmas.get(t)).filter(Boolean);
          const baixas = ts.filter((t) => mediaEscola !== null && t.media_pct < mediaEscola);
          return {
            professor: p.professor, notas_em_falta: p.em_falta,
            turmas_abaixo_da_media: baixas.map((t) => `${t.turma} (${fmt(t.media_pct)} %)`).join(', ') || '—',
            atencao: p.em_falta > 0 && baixas.length > 0 ? 'sim' : 'não',
            n_baixas: baixas.length,
          };
        }).filter((l) => l.notas_em_falta > 0 || l.n_baixas > 0)
          .sort((a, b) => (b.atencao === 'sim') - (a.atencao === 'sim') || b.notas_em_falta - a.notas_em_falta || b.n_baixas - a.n_baixas);
        return {
          cards: [
            { label: 'Professores com notas em falta', value: linhas.filter((l) => l.notas_em_falta > 0).length },
            { label: 'Com notas em falta E turmas abaixo da média', value: linhas.filter((l) => l.atencao === 'sim').length },
            { label: 'Média das turmas (% da escala)', value: r1(mediaEscola) ?? 0 },
          ],
          chart: { type: 'bar', title: 'Notas em falta por professor', dataKey: 'valor', nameKey: 'etiqueta', data: linhas.filter((l) => l.notas_em_falta > 0).map((l) => ({ etiqueta: l.professor, valor: l.notas_em_falta })) },
          table: { columns: [{ key: 'professor', label: 'Professor' }, { key: 'notas_em_falta', label: 'Notas em falta' }, { key: 'turmas_abaixo_da_media', label: 'Turmas abaixo da média' }, { key: 'atencao', label: 'Merece atenção' }], rows: linhas },
          rows: linhas,
        };
      },
    },

    diagnostico_escola: {
      id: 'diagnostico_escola',
      name: 'Diagnóstico geral da escola',
      description: 'Analisa desempenho académico, turmas, professores, faltas, inscrições, capacidade e qualidade dos dados; lista os problemas por prioridade, com o indicador que os sustenta, quem é afectado e uma recomendação.',
      formula: 'cada problema vem de um indicador do catálogo; prioridade alta/média/baixa por limiares fixos (ex.: turma com mais de 40 % de alunos com negativas é alta)',
      source: 'todas as métricas do catálogo (só leitura)',
      period: 'situação actual do ano lectivo',
      chart: 'bar',
      keywords: [],
      async run() {
        const [turmas, risco, lanc, faltas, discs, inscr, qualidade, cobertura, completude] = await Promise.all([
          run('ranking_turmas', 'piores turmas'), run('indice_risco'), run('lancamento_notas'), run('faltas_e_resultados'),
          run('media_por_disciplina'), run('inscricoes_detalhe'), run('qualidade_dados'), run('cobertura_docente'), run('completude_avaliacoes'),
        ]);
        const card = (res, label) => ((res.cards || []).find((c) => c.label === label) || {}).value;
        const problemas = [];
        const add = (area, prioridade, problema, evidencia, afectados, recomendacao) => problemas.push({ area, prioridade, problema, evidencia, afectados, recomendacao });

        for (const t of (turmas.rows || []).filter((x) => x.alunos && x.com_negativas / x.alunos > 0.3)) {
          const pctNeg = Math.round((t.com_negativas / t.alunos) * 100);
          add('Turmas', pctNeg > 40 ? 'alta' : 'média', `Muitos alunos com negativas em ${t.turma}`, `${t.com_negativas} de ${t.alunos} alunos (${pctNeg} %); média ${fmt(t.media_pct)} % da escala`, t.turma,
            'Reunir os professores da turma e definir apoio nas disciplinas com mais negativas.');
        }
        const altos = (risco.rows || []).filter((r) => r.nivel === 'alto');
        if (altos.length) {
          add('Alunos', altos.length >= 5 ? 'alta' : 'média', 'Alunos em risco alto', `${altos.length} aluno(s) com índice ≥ 50`, altos.slice(0, 5).map((r) => r.aluno).join(', ') + (altos.length > 5 ? '…' : ''),
            'Contactar os encarregados e acompanhar estes alunos primeiro.');
        }
        // Só disciplinas com amostra suficiente (10 ou mais resultados).
        const piorDisc = (discs.rows || []).find((d) => d.resultados >= 10);
        if (piorDisc && piorDisc.valor < 55) {
          add('Disciplinas', piorDisc.valor < 50 ? 'alta' : 'média', `Desempenho baixo em ${piorDisc.etiqueta}`, `média ${fmt(piorDisc.valor)} % da escala; aprovação ${fmt(piorDisc.taxa_aprovacao)} %`, piorDisc.etiqueta,
            'Rever a planificação e reforçar aulas de apoio nesta disciplina.');
        }
        const emFalta = card(lanc, 'Notas em falta');
        if (emFalta) {
          const profs = [...new Set((lanc.rows || []).filter((l) => l.em_falta > 0).map((l) => l.professor))];
          add('Professores', emFalta > 20 ? 'alta' : 'média', 'Notas por lançar', `${emFalta} nota(s) em falta`, profs.join(', '), 'Pedir os lançamentos antes de fechar a pauta.');
        }
        const g6 = (faltas.rows || []).find((l) => l.grupo === '6 ou mais');
        const g0 = (faltas.rows || []).find((l) => l.grupo === '0');
        if (g6 && g0 && g6.com_negativas_pct - g0.com_negativas_pct >= 20) {
          add('Faltas', 'média', 'Alunos com muitas faltas têm mais negativas', `com 6+ faltas: ${fmt(g6.com_negativas_pct)} % com negativas; sem faltas: ${fmt(g0.com_negativas_pct)} % (associação, não causa)`, `${g6.alunos} aluno(s) com 6+ faltas injustificadas`,
            'Acompanhar a assiduidade destes alunos com os encarregados.');
        }
        const incompletos = card(completude, 'Resultados incompletos');
        const compl = card(completude, 'Completude (%)');
        if (incompletos && compl < 95) {
          add('Avaliações', compl < 85 ? 'alta' : 'média', 'Avaliações incompletas', `${incompletos} resultado(s) sem as duas provas (completude ${fmt(compl)} %)`, ((completude.rows || [])[0] || {}).turma || '—',
            'Confirmar se as provas foram feitas e lançá-las.');
        }
        const semProf = card(cobertura, 'Disciplinas sem professor (turma × disciplina)');
        if (semProf) add('Organização', 'média', 'Disciplinas do currículo sem professor', `${semProf} combinação(ões) turma × disciplina`, ((cobertura.rows || []).map((r) => r.turma)).join(', '), 'Atribuir professor ou corrigir o currículo da classe.');
        const pend = card(inscr, 'Pendentes / em análise');
        if (pend) {
          const maisAntiga = (inscr.rows || [])[0];
          add('Inscrições', maisAntiga && maisAntiga.dias > 15 ? 'média' : 'baixa', 'Inscrições por decidir', `${pend} pendente(s)${maisAntiga ? `; a mais antiga há ${maisAntiga.dias} dia(s)` : ''}`, '—', 'Decidir as inscrições pendentes para libertar vagas.');
        }
        for (const q of (qualidade.rows || []).filter((x) => (x.registos || 0) > 0 && x.verificacao.indexOf('incompletas') === -1)) {
          add('Qualidade dos dados', q.gravidade === 'alta' ? 'alta' : q.gravidade === 'média' ? 'média' : 'baixa', q.verificacao, `${q.registos} registo(s)`, q.exemplos, 'Corrigir os registos indicados.');
        }
        const ordem = { alta: 0, média: 1, baixa: 2 };
        problemas.sort((a, b) => ordem[a.prioridade] - ordem[b.prioridade]);
        const porArea = new Map();
        for (const p of problemas) porArea.set(p.area, (porArea.get(p.area) || 0) + 1);
        return {
          cards: [
            { label: 'Problemas identificados', value: problemas.length },
            { label: 'Prioridade alta', value: problemas.filter((p) => p.prioridade === 'alta').length },
            { label: 'Prioridade média', value: problemas.filter((p) => p.prioridade === 'média').length },
            { label: 'Áreas analisadas', value: 8 },
          ],
          chart: { type: 'bar', title: 'Problemas por área', dataKey: 'valor', nameKey: 'etiqueta', data: [...porArea.entries()].map(([k, v]) => ({ etiqueta: k, valor: v })) },
          table: { columns: [{ key: 'prioridade', label: 'Prioridade' }, { key: 'area', label: 'Área' }, { key: 'problema', label: 'Problema' }, { key: 'evidencia', label: 'Indicador' }, { key: 'afectados', label: 'Afectados' }, { key: 'recomendacao', label: 'Recomendação' }], rows: problemas },
          rows: problemas,
        };
      },
    },
  };
}

function matchComposite(n) {
  if (/\b(diagnostico|avaliacao) (geral|completo|global)\b|\bdiagnostico (da|do) (escola|colegio)\b|\bprincipais problemas\b|\bo que (precisa|devemos|deve) (de )?(melhorar|corrigir)\b/.test(n)) return 'diagnostico_escola';
  if (/\bturmas?\b/.test(n) && /\b(pior|piores)\b/.test(n) && /\bdisciplinas?\b/.test(n)) return 'turmas_e_disciplinas';
  if (/\bdisciplinas?\b/.test(n) && /\b(prejudic\w*|contribu\w*|puxam? para baixo)\b/.test(n)) return 'turmas_e_disciplinas';
  if (/\bprofessor(es)?\b/.test(n) && /\b(por lancar|pendentes?|em falta)\b/.test(n) && /\b(turmas?|aproveitamento|desempenho)\b/.test(n) && /\b(e|com)\b.*\b(baixo|fraco|pior|piores)\b/.test(n)) return 'professores_pendentes_e_turmas';
  return null;
}

module.exports = { build, matchComposite };

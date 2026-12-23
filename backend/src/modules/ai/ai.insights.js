function numeric(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+(?:[.,]\d+)?$/.test(value.trim())) return null;
  const parsed = Number(value.trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

const SMALL_SAMPLE = 30;

function cardValue(payload, label) {
  const card = (payload.cards || []).find((item) => item && item.label === label);
  return card ? numeric(card.value) : null;
}

function percent(value) {
  return Number(value.toFixed(1)).toLocaleString('pt-PT') + '%';
}

function buildInsights(payload = {}) {
  const metricId = payload.metric && payload.metric.id;
  const rows = Array.isArray(payload.rows)
    ? payload.rows
    : (Array.isArray(payload.table && payload.table.rows) ? payload.table.rows : []);
  const insights = [];

  const add = (type, title, detail) => {
    if (!detail || insights.length >= 8) return;
    insights.push({ type, title, detail });
  };

  if (payload.insufficientData) {
    add('warning', 'Dados insuficientes',
      'O indicador não tem registos completos suficientes para sustentar uma conclusão. Não interprete a ausência de dados como aprovação ou reprovação.');
  }

  if (metricId === 'resumo_executivo') {
    const registered = cardValue(payload, 'Alunos registados');
    if (registered != null && registered < SMALL_SAMPLE) {
      add('caution', 'Poucos dados',
        'Com apenas ' + registered.toLocaleString('pt-PT') + ' aluno' + (registered === 1 ? '' : 's') +
        ' registado' + (registered === 1 ? '' : 's') + ', as percentagens ainda não representam a realidade do colégio. Use estes valores só como verificação do sistema.');
    }
    const active = cardValue(payload, 'Alunos activos');
    if (registered > 0 && active != null) {
      add('finding', 'Registos de alunos activos',
        active.toLocaleString('pt-PT') + ' de ' + registered.toLocaleString('pt-PT') +
        ' alunos registados (' + percent((active / registered) * 100) +
        '). Activo quer dizer que a conta do aluno está activa no sistema.');
    }

    const complete = cardValue(payload, 'Resultados trimestrais completos');
    const incomplete = cardValue(payload, 'Resultados incompletos');
    if (complete != null && incomplete != null && complete + incomplete > 0) {
      const total = complete + incomplete;
      add('finding', 'Completude das avaliações',
        complete.toLocaleString('pt-PT') + ' de ' + total.toLocaleString('pt-PT') +
        ' resultados (cada aluno, em cada disciplina e trimestre) estão completos (' + percent((complete / total) * 100) +
        '); ' + incomplete.toLocaleString('pt-PT') + ' estão incompletos.');
      if (incomplete > 0) {
        add('recommendation', 'Completar os lançamentos',
          'Verifique as avaliações parciais e trimestrais em falta antes de comparar o aproveitamento entre períodos.');
      }
    }

    add('caution', 'Como interpretar a taxa',
      'A taxa de aprovação deste resumo é calculada sobre os resultados completos de cada aluno em cada disciplina e trimestre. Não representa a percentagem de alunos aprovados globalmente em todas as disciplinas.');
  }

  if (metricId === 'diagnostico_integrado') {
    const complete = cardValue(payload, 'Resultados académicos completos') || 0;
    const incomplete = cardValue(payload, 'Resultados académicos incompletos') || 0;
    const passed = cardValue(payload, 'Aprovados por disciplina/trimestre') || 0;
    const rate = cardValue(payload, 'Taxa de aprovação dos resultados (%)');
    const sample = payload.insightData || {};

    if (complete > 0 && rate != null) {
      add('finding', 'Aproveitamento dos resultados completos',
        passed.toLocaleString('pt-PT') + ' de ' + complete.toLocaleString('pt-PT') +
        ' resultados (aluno, disciplina e trimestre) são positivos (' + percent(rate) + ').');
    }

    if (sample.best && sample.worst && sample.comparableGroups > 0) {
      add('finding', 'Maior taxa observada em grupo comparável',
        sample.best.etiqueta + ': ' + percent(numeric(sample.best.taxa_aprovacao)) +
        ', com ' + sample.best.resultados_completos.toLocaleString('pt-PT') + ' resultados completos.');
      add('finding', 'Menor taxa observada em grupo comparável',
        sample.worst.etiqueta + ': ' + percent(numeric(sample.worst.taxa_aprovacao)) +
        ', com ' + sample.worst.resultados_completos.toLocaleString('pt-PT') + ' resultados completos.');
    } else {
      add('caution', 'Comparação ainda limitada',
        'Não existem pelo menos dois grupos com cinco ou mais resultados completos que permitam uma comparação mais estável.');
    }

    if (sample.belowThresholdGroups > 0) {
      add('caution', 'Amostras pequenas',
        sample.belowThresholdGroups.toLocaleString('pt-PT') +
        ' grupos têm entre um e quatro resultados completos e não foram usados para destacar maiores ou menores taxas. O limite de cinco é apenas uma regra prudencial de análise, não uma regra escolar.');
    }

    if (incomplete > 0) {
      add('warning', 'Lançamentos incompletos',
        incomplete.toLocaleString('pt-PT') +
        ' resultados sem as duas avaliações necessárias foram excluídos das taxas. Confirme os lançamentos antes de tirar conclusões.');
    }

    add('caution', 'Limite da cobertura académica',
      'O cruzamento utiliza as notas já lançadas. Não identifica, por si só, alunos sem qualquer lançamento nem confirma que o currículo de cada turma esteja completo.');

    add('caution', 'Causas ainda não demonstradas',
      'Uma taxa baixa identifica um ponto a investigar, mas não prova a sua causa nem mede a qualidade de um professor. Valide contexto da turma, assiduidade, currículo e lançamentos antes de atribuir responsabilidades.');

    if (sample.worst) {
      add('recommendation', 'Priorizar a revisão dos grupos sinalizados',
        'Comece por validar as pautas e os lançamentos do grupo com menor taxa observada; compare depois contexto, assiduidade e cobertura curricular antes de decidir qualquer intervenção.');
    }
  }

  if (metricId === 'aproveitamento_global') {
    const evaluable = cardValue(payload, 'Alunos avaliáveis');
    const positive = cardValue(payload, 'Alunos com resultado positivo');
    const negative = cardValue(payload, 'Alunos com resultado negativo');
    const incomplete = cardValue(payload, 'Alunos com avaliações em falta');
    const withoutCurriculum = cardValue(payload, 'Alunos em turmas sem currículo confirmado');
    const rate = cardValue(payload, 'Taxa global de aprovação (%)');

    if (evaluable != null && positive != null && rate != null) {
      add('finding', 'Resultado global dos alunos avaliáveis',
        positive.toLocaleString('pt-PT') + ' de ' + evaluable.toLocaleString('pt-PT') +
        ' alunos avaliáveis têm resultado positivo em todas as disciplinas consideradas (' + percent(rate) + ').' +
        (negative != null ? ' ' + negative.toLocaleString('pt-PT') + ' têm resultado negativo.' : ''));
    }
    if (incomplete > 0) {
      add('warning', 'Avaliações em falta',
        incomplete.toLocaleString('pt-PT') +
        ' alunos com currículo verificável não têm todas as avaliações exigidas no período e foram excluídos do denominador. Não são classificados como reprovados.');
      add('recommendation', 'Rever avaliações pendentes',
        'Confirme os lançamentos parciais e trimestrais em falta e volte a executar o indicador depois da actualização.');
    }
    if (withoutCurriculum > 0) {
      add('warning', 'Currículo por confirmar',
        withoutCurriculum.toLocaleString('pt-PT') +
        ' alunos pertencem a turmas cujo currículo não pôde ser confirmado; esses alunos não entram na taxa global.');
      add('recommendation', 'Validar o currículo das turmas',
        'Confirme a associação da turma ao curso e a configuração das disciplinas por classe antes de comparar os resultados.');
    }
  }

  if (metricId === 'desempenho_por_turma') {
    const comparable = rows.map((row) => ({
      label: row.etiqueta || row.turma || 'Turma sem designação',
      rate: numeric(row.taxa_aprovacao),
      denominator: numeric(row.resultados_completos),
      incomplete: numeric(row.incompletos) || 0,
    })).filter((row) => row.rate != null && row.denominator > 0);

    if (comparable.length >= 2) {
      const highest = comparable.reduce((best, row) => row.rate > best.rate ? row : best);
      const lowest = comparable.reduce((worst, row) => row.rate < worst.rate ? row : worst);
      if (highest.rate === lowest.rate) {
        add('finding', 'Comparação entre turmas',
          'As ' + comparable.length + ' turmas com resultados completos apresentam a mesma taxa de aprovação (' + percent(highest.rate) + ').');
      } else {
        add('finding', 'Maior taxa observada',
          highest.label + ': ' + percent(highest.rate) + ', com base em ' + highest.denominator.toLocaleString('pt-PT') + ' resultados completos.');
        add('finding', 'Menor taxa observada',
          lowest.label + ': ' + percent(lowest.rate) + ', com base em ' + lowest.denominator.toLocaleString('pt-PT') + ' resultados completos.');
      }
    } else if (comparable.length === 1) {
      add('caution', 'Comparação limitada',
        'Só existe uma turma com resultados completos; este conjunto não permite comparar turmas.');
    }

    const incompleteTotal = comparable.reduce((sum, row) => sum + row.incomplete, 0);
    if (incompleteTotal > 0) {
      add('warning', 'Resultados incompletos',
        incompleteTotal.toLocaleString('pt-PT') + ' resultados incompletos foram excluídos das taxas de aprovação.');
    }
  }

  if (metricId === 'desempenho_por_professor') {
    const comparable = rows.map((row) => ({
      label: row.etiqueta || 'Professor sem designação',
      rate: numeric(row.taxa_aprovacao),
      denominator: numeric(row.resultados_completos),
    })).filter((row) => row.rate != null && row.denominator > 0);

    if (comparable.length >= 2) {
      const highest = comparable.reduce((best, row) => row.rate > best.rate ? row : best);
      const lowest = comparable.reduce((worst, row) => row.rate < worst.rate ? row : worst);
      add('finding', 'Resultados atribuíveis',
        'Entre os grupos de resultados atribuíveis, a maior taxa observada é de ' + highest.label +
        ' (' + percent(highest.rate) + '; ' + highest.denominator + ' resultados completos) e a menor é de ' +
        lowest.label + ' (' + percent(lowest.rate) + '; ' + lowest.denominator + ' resultados completos).');
    }

    const notAttributable = cardValue(payload, 'Resultados não atribuíveis');
    if (notAttributable > 0) {
      add('warning', 'Lançamentos sem atribuição consistente',
        notAttributable.toLocaleString('pt-PT') +
        ' resultados completos não puderam ser atribuídos a um único professor, porque os dois lançamentos não identificam o mesmo docente.');
      add('recommendation', 'Completar a atribuição dos lançamentos',
        'Verifique o registo do professor responsável pela avaliação parcial e pela trimestral.');
    }
    add('caution', 'Limite desta análise',
      'A taxa descreve resultados académicos associados aos lançamentos do professor; não mede causalidade, qualidade pedagógica nem desempenho individual do docente.');
  }

  if (metricId === 'media_por_disciplina') {
    const comparable = rows.map((row) => ({
      label: row.etiqueta || row.disciplina || 'Disciplina sem designação',
      value: numeric(row.valor),
    })).filter((row) => row.value != null);

    if (comparable.length >= 2) {
      const highest = comparable.reduce((best, row) => row.value > best.value ? row : best);
      const lowest = comparable.reduce((worst, row) => row.value < worst.value ? row : worst);
      add('finding', 'Maior média normalizada', highest.label + ': ' + percent(highest.value) + '.');
      add('finding', 'Menor média normalizada', lowest.label + ': ' + percent(lowest.value) + '.');
    }
    add('caution', 'Escalas comparáveis',
      'As médias são normalizadas para percentagem para permitir comparar classes com escalas 0–10 e 0–20; não são valores brutos da pauta.');
  }

  if (metricId === 'actividade_periodos') {
    const periods = rows.map((row) => ({
      label: row.etiqueta || (row.trimestre + '.º trimestre'),
      period: numeric(row.trimestre),
      average: numeric(row.media_percentual),
      count: numeric(row.resultados_completos) || 0,
      incomplete: numeric(row.incompletos) || 0,
    })).filter((row) => row.average != null && row.count > 0)
      .sort((a, b) => (a.period || 0) - (b.period || 0));

    if (periods.length >= 2) {
      const first = periods[0];
      const last = periods[periods.length - 1];
      const change = Number((last.average - first.average).toFixed(1));
      const movement = change > 0 ? 'subiu' : change < 0 ? 'desceu' : 'manteve-se';
      add('finding', 'Variação entre períodos',
        'A média normalizada ' + movement + ' ' +
        Math.abs(change).toLocaleString('pt-PT', { maximumFractionDigits: 1 }) +
        ' pontos percentuais entre ' + first.label + ' (' + percent(first.average) +
        ') e ' + last.label + ' (' + percent(last.average) + ').');
    } else {
      add('caution', 'Tendência não calculável',
        'São necessários pelo menos dois trimestres com resultados completos para descrever uma evolução.');
    }

    const incompleteTotal = periods.reduce((sum, row) => sum + row.incomplete, 0);
    if (incompleteTotal > 0) {
      add('warning', 'Avaliações incompletas',
        incompleteTotal.toLocaleString('pt-PT') + ' resultados incompletos foram excluídos das médias e taxas.');
    }
  }

  if (metricId === 'faltas_distribuicao') {
    const total = cardValue(payload, 'Total de faltas');
    const highest = rows.map((row) => ({
      label: row.etiqueta || row.disciplina || 'Disciplina',
      count: numeric(row.valor),
    })).filter((row) => row.count != null)
      .sort((a, b) => b.count - a.count)[0];

    if (highest && total > 0) {
      add('finding', 'Disciplina com mais faltas',
        highest.label + ': ' + highest.count.toLocaleString('pt-PT') + ' de ' +
        total.toLocaleString('pt-PT') + ' faltas registadas (' +
        percent((highest.count / total) * 100) + ').');
    }
  }

  if (metricId === 'taxa_notas_positivas') {
    const complete = cardValue(payload, 'Resultados completos');
    const incomplete = cardValue(payload, 'Resultados incompletos');
    const passed = cardValue(payload, 'Aprovados');
    const rate = cardValue(payload, 'Taxa de aprovação trimestral (%)');
    if (complete != null && passed != null && rate != null) {
      add('finding', 'Taxa sobre resultados completos',
        passed.toLocaleString('pt-PT') + ' de ' + complete.toLocaleString('pt-PT') +
        ' resultados completos são positivos (' + percent(rate) +
        '). A unidade de contagem é o resultado aluno-disciplina-trimestre, não o aluno.');
    }
    if (incomplete > 0) {
      add('warning', 'Resultados excluídos',
        incomplete.toLocaleString('pt-PT') + ' resultados incompletos não entram no denominador.');
    }
  }

  if (metricId === 'lancamento_notas' && rows.length) {
    const emFalta = rows.filter((r) => Number(r.em_falta) > 0);
    if (emFalta.length) {
      add('finding', 'Notas em falta',
        emFalta.slice(0, 3).map((r) => r.professor + ' — ' + r.disciplina + ', ' + r.turma + ' (' + r.em_falta + ' em falta; ' + r.periodos_em_falta + ')').join('; ') +
        (emFalta.length > 3 ? '; e mais ' + (emFalta.length - 3) + '.' : '.'));
      add('recommendation', 'Pedir os lançamentos em falta',
        'Contacte os professores indicados antes de fechar a pauta do período. Pode também criar um plano de intervenção para as provas em falta.');
    } else {
      add('finding', 'Lançamentos em dia', 'Todas as turmas têm as notas lançadas até ao período mais avançado de cada turma.');
    }
    add('caution', 'Período em curso',
      'O período que ainda está a decorrer numa turma não conta como falta: só conta o que já devia estar lançado.');
  }

  if (metricId === 'assiduidade_por_turma' && rows.length) {
    const pior = rows.slice().sort((a, b) => b.faltas_por_aluno - a.faltas_por_aluno)[0];
    add('finding', 'Turma com mais faltas por aluno',
      pior.turma + ': ' + pior.faltas_por_aluno.toLocaleString('pt-PT') + ' faltas por aluno (' + pior.alunos_muitas_faltas + ' aluno(s) com 5 ou mais).');
    const muitas = rows.reduce((t, r) => t + (Number(r.alunos_muitas_faltas) || 0), 0);
    if (muitas) {
      add('recommendation', 'Acompanhar os alunos com muitas faltas',
        muitas + ' aluno(s) têm 5 ou mais faltas. Faltas injustificadas acima do limite da disciplina podem levar à retenção; vale a pena contactar os encarregados.');
    }
  }

  if (metricId === 'evolucao_inscricoes' && rows.length === 1) {
    add('caution', 'Só um mês de dados', 'Ainda só há registos de um mês, por isso não é possível falar de tendência.');
  }

  if (metricId === 'painel_direccao' && Array.isArray(payload.cards)) {
    const fora = payload.cards.filter((c) => c.estado === 'vermelho');
    if (fora.length) {
      add('warning', 'Fora da meta',
        fora.map((c) => c.label + ': ' + Number(c.value).toLocaleString('pt-PT', { maximumFractionDigits: 1 }) + ' (' + c.meta + ')').join('; ') + '.');
    }
    const neg = payload.cards.find((c) => c.key === 'negativas_pct' && c.variacaoTexto);
    if (neg) {
      add(neg.variacao > 0 ? 'warning' : 'finding', neg.variacao > 0 ? 'Negativas a subir' : 'Negativas a descer',
        'Alunos com negativas: ' + neg.variacaoTexto + '.');
    }
  }

  if (metricId === 'evolucao_trimestral' && payload.insightData) {
    const v = payload.insightData.variacaoGlobal;
    if (v) {
      add(v.valor > 0 ? 'warning' : 'finding', v.valor > 0 ? 'Situação a piorar' : 'Situação a melhorar',
        'Do ' + v.de + '.º para o ' + v.para + '.º trimestre, a percentagem de alunos com negativas ' +
        (v.valor > 0 ? 'subiu ' : 'desceu ') + Math.abs(v.valor).toLocaleString('pt-PT') + ' pontos percentuais.');
    } else {
      add('caution', 'Só um trimestre com notas', 'Ainda não há dois trimestres com notas, por isso não é possível medir a evolução.');
    }
    const piorar = rows.filter((r) => r.tendencia === 'a piorar');
    if (piorar.length) add('recommendation', 'Turmas a piorar', piorar.map((r) => r.turma + ' (+' + r.variacao + ' pp)').join(', ') + '. Vale a pena falar com os professores destas turmas.');
  }

  if (metricId === 'comparacao_anos' && rows.length === 1) {
    add('caution', 'Só um ano lectivo', 'Só há notas de um ano lectivo. A comparação fica disponível quando houver notas de pelo menos dois anos.');
  }

  if (metricId === 'indice_risco' && rows.length) {
    const altos = rows.filter((r) => r.nivel === 'alto');
    if (altos.length) {
      add('finding', 'Prioridade de apoio',
        altos.slice(0, 3).map((r) => r.aluno + ' (' + r.turma + ', índice ' + r.indice + ': ' + r.motivos + ')').join('; ') +
        (altos.length > 3 ? '; e mais ' + (altos.length - 3) + '.' : '.'));
      add('recommendation', 'Agir primeiro nos casos de risco alto',
        'Combine apoio pedagógico e contacto com os encarregados destes alunos; reveja o índice no fim de cada mês.');
    } else {
      add('finding', 'Sem risco alto', 'Nenhum aluno tem neste momento índice de risco alto (50 ou mais).');
    }
    add('caution', 'O que o índice mede', 'Junta negativas, disciplinas perto do mínimo, descida da média e faltas injustificadas. É um sinal para agir cedo, não uma previsão de reprovação.');
  }

  if (metricId === 'painel_direccao' && rows.length) {
    const pior = rows[0];
    if (pior && pior.com_negativas > 0) {
      add('finding', 'Turma que mais precisa de apoio',
        pior.turma + ': ' + pior.com_negativas + ' de ' + pior.alunos + ' alunos com pelo menos uma negativa neste momento (' + percent(pior.negativas_pct) + ').');
    }
    const atraso = rows.filter((r) => r.notas_lancadas_pct !== null && r.notas_lancadas_pct < 100);
    if (atraso.length) {
      add('finding', 'Turmas com notas em falta', atraso.map((r) => r.turma + ' (' + percent(r.notas_lancadas_pct) + ' lançadas)').join(', ') + '.');
    }
    add('caution', 'Ano lectivo em curso',
      'As negativas usam a média actual com as notas já lançadas; não significam reprovação no fim do ano.');
  }

  return insights.slice(0, 8);
}

module.exports = {
  SMALL_SAMPLE, buildInsights };

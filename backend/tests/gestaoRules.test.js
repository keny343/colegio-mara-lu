const {
  trimestreDoPeriodo, validarCalendario, trimestreDaData, situacaoCalendario,
  estadoPautas, periodoBloqueado, validarMotivo, mesmaNota, notasEmFalta, propostaTransicao, isoData,
} = require('../src/utils/gestaoRules');

const CAL = [
  { trimestre: 1, data_inicio: '2026-09-01', data_fim: '2026-12-15', prazo_notas: '2026-12-20' },
  { trimestre: 2, data_inicio: '2027-01-05', data_fim: '2027-04-10', prazo_notas: null },
  { trimestre: 3, data_inicio: '2027-04-20', data_fim: '2027-07-15', prazo_notas: '2027-07-20' },
];

describe('trimestreDoPeriodo', () => {
  test('provas dos trimestres e pauta final', () => {
    expect(trimestreDoPeriodo('1PP')).toBe(1);
    expect(trimestreDoPeriodo('2PT')).toBe(2);
    expect(trimestreDoPeriodo('3PP')).toBe(3);
    ['REC', 'EXN', 'DEF', 'CH2'].forEach((p) => expect(trimestreDoPeriodo(p)).toBe(4));
    expect(trimestreDoPeriodo('XYZ')).toBeNull();
  });
});

describe('validarCalendario', () => {
  test('aceita um calendário válido, por ordem', () => {
    const v = validarCalendario(2026, [CAL[2], CAL[0], CAL[1]]);
    expect(v.ok).toBe(true);
    expect(v.trimestres.map((t) => t.trimestre)).toEqual([1, 2, 3]);
    expect(v.trimestres[0].ano_letivo).toBe(2026);
  });
  test('recusa trimestres em falta, datas inválidas, início depois do fim e sobreposição', () => {
    expect(validarCalendario(2026, CAL.slice(0, 2)).ok).toBe(false);
    expect(validarCalendario(2026, [{ ...CAL[0], data_inicio: '2026-02-30' }, CAL[1], CAL[2]]).ok).toBe(false);
    expect(validarCalendario(2026, [{ ...CAL[0], data_fim: '2026-08-01' }, CAL[1], CAL[2]]).message).toMatch(/início tem de ser antes do fim/);
    expect(validarCalendario(2026, [CAL[0], { ...CAL[1], data_inicio: '2026-12-10' }, CAL[2]]).message).toMatch(/depois do fim/);
    expect(validarCalendario(2026, [CAL[0], CAL[1], { ...CAL[2], prazo_notas: '2027-01-01' }]).message).toMatch(/prazo/);
    expect(validarCalendario(1990, CAL).ok).toBe(false);
  });
});

describe('trimestreDaData e situacaoCalendario', () => {
  test('encontra o trimestre e as férias', () => {
    expect(trimestreDaData(CAL, '2026-10-05')).toBe(1);
    expect(trimestreDaData(CAL, '2027-01-05')).toBe(2);
    expect(trimestreDaData(CAL, '2026-12-25')).toBeNull();
    expect(trimestreDaData(CAL, new Date('2027-05-01T00:00:00Z'))).toBe(3);
  });
  test('trimestre a decorrer e prazos terminados', () => {
    const s = situacaoCalendario(CAL, '2026-12-21');
    expect(s[0]).toMatchObject({ a_decorrer: false, prazo_terminado: true });
    expect(s[1].prazo_terminado).toBe(false);
    expect(situacaoCalendario(CAL, '2026-10-01')[0].a_decorrer).toBe(true);
  });
  test('isoData usa UTC para datas da base de dados', () => {
    expect(isoData(new Date('2026-09-01T00:00:00Z'))).toBe('2026-09-01');
    expect(isoData('2026-09-01T10:00:00')).toBe('2026-09-01');
    expect(isoData('')).toBeNull();
  });
});

describe('estadoPautas e periodoBloqueado', () => {
  const eventos = [
    { id: 1, turma_id: 7, trimestre: 1, accao: 'fechar', criado_em: '2026-12-16T10:00:00Z' },
    { id: 2, turma_id: 7, trimestre: 1, accao: 'reabrir', motivo: 'Correcção', criado_em: '2026-12-17T10:00:00Z' },
    { id: 3, turma_id: 7, trimestre: 1, accao: 'fechar', criado_em: '2026-12-18T10:00:00Z' },
    { id: 4, turma_id: 7, trimestre: 2, accao: 'fechar', criado_em: '2027-04-11T10:00:00Z' },
    { id: 5, turma_id: 7, trimestre: 2, accao: 'reabrir', criado_em: '2027-04-12T10:00:00Z' },
  ];
  test('vale o evento mais recente e conta reaberturas', () => {
    const e = estadoPautas([...eventos].reverse());
    expect(e.get('7-1')).toMatchObject({ fechada: true, reaberturas: 1 });
    expect(e.get('7-2')).toMatchObject({ fechada: false, ultima_accao: 'reabrir' });
  });
  test('bloqueia os períodos do trimestre fechado e tudo com a pauta final fechada', () => {
    const e = estadoPautas(eventos);
    expect(periodoBloqueado(e, 7, '1PT')).toEqual({ bloqueado: true, trimestre: 1 });
    expect(periodoBloqueado(e, 7, '2PP').bloqueado).toBe(false);
    expect(periodoBloqueado(e, 8, '1PT').bloqueado).toBe(false);
    const comFinal = estadoPautas([...eventos, { id: 6, turma_id: 7, trimestre: 4, accao: 'fechar', criado_em: '2027-07-30T10:00:00Z' }]);
    expect(periodoBloqueado(comFinal, 7, '2PP')).toEqual({ bloqueado: true, trimestre: 4 });
    expect(periodoBloqueado(comFinal, 7, 'REC').bloqueado).toBe(true);
  });
});

describe('motivo, comparação e notas em falta', () => {
  test('motivo com pelo menos 5 caracteres, espaços normalizados', () => {
    expect(validarMotivo('  ').ok).toBe(false);
    expect(validarMotivo('erro').ok).toBe(false);
    expect(validarMotivo('  erro   de  digitação ').value).toBe('erro de digitação');
    expect(validarMotivo('x'.repeat(900)).value).toHaveLength(500);
  });
  test('mesmaNota compara números', () => {
    expect(mesmaNota('12.00', 12)).toBe(true);
    expect(mesmaNota(12, 12.5)).toBe(false);
    expect(mesmaNota(null, null)).toBe(true);
    expect(mesmaNota(null, 0)).toBe(false);
  });
  test('notasEmFalta nunca é negativo', () => {
    expect(notasEmFalta({ alunos: 10, disciplinas: 3, lancadas: 50 })).toBe(10);
    expect(notasEmFalta({ alunos: 1, disciplinas: 1, lancadas: 5 })).toBe(0);
  });
});

describe('propostaTransicao', () => {
  const destino = [
    { id: 20, nome: '8A', serie_classe: 8, curso_id: null, turno: 'tarde', alunos: 5 },
    { id: 21, nome: '8B', serie_classe: 8, curso_id: null, turno: 'manha', alunos: 30 },
    { id: 22, nome: '7A', serie_classe: 7, curso_id: null, turno: 'manha', alunos: 10 },
    { id: 30, nome: '11 CFB', serie_classe: 11, curso_id: 3, turno: 'manha', alunos: 0 },
  ];
  const t7 = { serie_classe: 7, curso_id: null, turno: 'manha' };
  test('quem transita vai para a classe seguinte, preferindo o mesmo turno', () => {
    expect(propostaTransicao({ categoria: 'transita', turma: t7, turmasDestino: destino }))
      .toMatchObject({ accao: 'transita', classe_destino: 8, turma_destino_id: 21, turmas_possiveis: [21, 20] });
  });
  test('quem não transita repete a classe', () => {
    expect(propostaTransicao({ categoria: 'nao_transita', turma: t7, turmasDestino: destino }))
      .toMatchObject({ accao: 'repete', classe_destino: 7, turma_destino_id: 22 });
  });
  test('recurso e incompleto ficam pendentes', () => {
    expect(propostaTransicao({ categoria: 'recurso', turma: t7 }).accao).toBe('pendente');
    expect(propostaTransicao({ categoria: 'incompleto', turma: t7 }).accao).toBe('pendente');
  });
  test('9.ª classe exige escolher o curso; última classe do curso conclui', () => {
    expect(propostaTransicao({ categoria: 'transita', turma: { serie_classe: 9, curso_id: null } }).accao).toBe('escolher_curso');
    expect(propostaTransicao({ categoria: 'transita', turma: { serie_classe: 12, curso_id: 3 }, ultimaClasse: 12 }).accao).toBe('conclui');
    expect(propostaTransicao({ categoria: 'transita', turma: { serie_classe: 10, curso_id: 3 }, ultimaClasse: 12, turmasDestino: destino }))
      .toMatchObject({ accao: 'transita', turma_destino_id: 30 });
  });
  test('sem turma de destino a proposta diz porquê', () => {
    const p = propostaTransicao({ categoria: 'transita', turma: { serie_classe: 5, curso_id: null }, turmasDestino: destino });
    expect(p.turma_destino_id).toBeNull();
    expect(p.motivo).toMatch(/6\.ª classe/);
  });
});

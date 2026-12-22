const db = require('../../../src/config/database');
const aiTools = require('../../../src/modules/ai/ai.tools');
const aiAlerts = require('../../../src/modules/ai/ai.alerts');
const { sendAlerts } = require('../../../src/modules/ai/ai.controller');

const risco = { turmas: [{ turma: '7.ª A', alunos_total: 10, alunos_com_negativas: 1, lista: [{ aluno: 'Ana', negativas: [{ disciplina: 'Matemática', media: 7.5 }] }] }] };

describe('Alertas de apoio à decisão', () => {
  afterEach(() => jest.restoreAllMocks());

  test('mensagens claras, sem termos técnicos', () => {
    const r = aiAlerts.riskMessage(risco);
    expect(r.titulo).toBe('1 aluno(s) com negativas nas suas turmas');
    expect(r.mensagem).toContain('7.ª A: 1 de 10 aluno(s) com negativas — Ana (Matemática 7,5).');
    expect(aiAlerts.riskMessage({ turmas: [{ ...risco.turmas[0], alunos_com_negativas: 0 }] })).toBeNull();
    const m = aiAlerts.missingMessage([{ disciplina: 'Física', turma: '9.ª A', periodos_em_falta: '2PT', em_falta: 3 }, { em_falta: 0 }]);
    expect(m.mensagem).toContain('Física, 9.ª A (2PT: 3 nota(s))');
  });

  test('cada destinatário recebe a lista com as SUAS permissões; repetidos não voltam a ser enviados', async () => {
    const query = jest.spyOn(db, 'query')
      .mockResolvedValueOnce([[]]) // lançamentos
      .mockResolvedValueOnce([[{ id: 20, nome: 'Esperança', role: 'professor' }, { id: 30, nome: 'Carlos', role: 'coordenador', curso_coordenado: 'Informática' }]])
      .mockResolvedValueOnce([[{ usuario_id: 30, titulo: '1 aluno(s) com negativas nas suas turmas', mensagem: aiAlerts.riskMessage(risco).mensagem }]]);
    const tool = jest.spyOn(aiTools, 'alunosEmRisco').mockResolvedValue(risco);

    const plan = await aiAlerts.preview();
    expect(tool).toHaveBeenCalledWith(expect.objectContaining({ id: 20, role: 'professor' }));
    expect(tool).toHaveBeenCalledWith(expect.objectContaining({ id: 30, role: 'coordenador', curso_coordenado: 'Informática' }));
    expect(plan.total).toBe(2);
    expect(plan.novos).toBe(1);
    expect(plan.alertas.find((a) => a.usuario_id === 30).repetido).toBe(true);
    expect(query).toHaveBeenCalledTimes(3);
  });

  test('o envio exige confirmação explícita', async () => {
    const res = { status: jest.fn(() => res), json: jest.fn(() => res) };
    const send = jest.spyOn(aiAlerts, 'send');
    await sendAlerts({ user: { id: 1 }, body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(send).not.toHaveBeenCalled();
  });
});

const db = require('../../../src/config/database');
const aiTools = require('../../../src/modules/ai/ai.tools');
const systemGuide = require('../../../src/modules/ai/ai.systemGuide');
const aiMetrics = require('../../../src/modules/ai/ai.metrics');
const { createService } = require('../../../src/modules/ai/ai.interventions');

afterEach(() => jest.restoreAllMocks());

describe('Assistente geral — passos reais dos ecrãs', () => {
  test('aprovar inscrição: «Alterar status» e escolha da turma', () => {
    const r = systemGuide.howToReply('admin', 'Como aprovo uma inscrição e coloco o aluno numa turma?');
    expect(r).toContain('«Alterar status»');
    expect(r).toContain('Turma (matrícula académica)');
    expect(r).not.toContain('Adicionar aluno');
  });
  test('corrigir nota: página Notas e botão de guardar (coordenador); professor pede ao coordenador', () => {
    expect(systemGuide.howToReply('coordenador', 'Como altero uma nota que um professor lançou mal?')).toContain('Abra «Notas»');
    expect(systemGuide.howToReply('professor', 'como corrijo uma nota?')).toContain('coordenador');
  });
  test('faltas: cada perfil tem o seu caminho', () => {
    expect(systemGuide.howToReply('professor', 'como registo uma falta?')).toContain('«Registar Faltas»');
    expect(systemGuide.howToReply('aluno', 'como justifico uma falta?')).toContain('«Justificar»');
    expect(systemGuide.howToReply('admin', 'onde vejo as faltas?')).toContain('Assistente de BI');
  });
  test('perguntas que não são «como faço» seguem para o assistente', () => {
    expect(systemGuide.howToReply('admin', 'Quantas inscrições temos?')).toBeNull();
  });
});

describe('Ferramentas novas', () => {
  test('horário: turma pelo nome (texto normalizado) e do próprio professor', async () => {
    const q = jest.spyOn(db, 'query')
      .mockResolvedValueOnce([[{ id: 3, nome: '7.ª A' }, { id: 4, nome: '10.ª INF-A' }]])
      .mockResolvedValueOnce([[{ dia_semana: 'segunda', hora_inicio: '07:30:00', hora_fim: '09:00:00', sala: 'Sala 11', disciplina: 'Física', turma: '7.ª A', professor: 'Adelino' }]]);
    const r = await aiTools.horarioStaff({ id: 1, role: 'admin' }, 'qual e o horario da 7 a a segunda feira');
    expect(r.ambito).toBe('turma 7.ª A');
    expect(q.mock.calls[1][1]).toEqual([3]);
    expect(r.aulas[0]).toMatchObject({ dia: 'segunda', inicio: '07:30', disciplina: 'Física', professor: 'Adelino' });

    q.mockReset();
    q.mockResolvedValueOnce([[{ id: 3, nome: '7.ª A' }]]).mockResolvedValueOnce([[]]);
    const p = await aiTools.horarioStaff({ id: 9, role: 'professor' }, 'qual e o meu horario');
    expect(p.ambito).toBe('o seu horário');
    expect(q.mock.calls[1][1]).toEqual([9]);
  });

  test('horário: administrador sem turma reconhecida recebe a pergunta «de que turma?»', async () => {
    jest.spyOn(db, 'query').mockResolvedValueOnce([[{ id: 3, nome: '7.ª A' }]]);
    const r = await aiTools.horarioStaff({ id: 1, role: 'admin' }, 'qual e o horario');
    expect(r.erro).toBe('turma_nao_encontrada');
  });

  test('turma escrita sem «ª» encontra o nome guardado', () => {
    const nomes = ['9.ª A', '10.ª INF-A', '12.ª CEJ-A'];
    expect(aiTools.matchStoredName('10 inf a', nomes)).toBe('10.ª INF-A');
    expect(aiTools.matchStoredName('9.ª A', nomes)).toBe('9.ª A');
  });
});

describe('BI — perguntas que antes iam para o indicador errado', () => {
  test.each([
    ['Quantos alunos activos há?', 'alunos_ativos'],
    ['Quantos alunos há por professor?', 'capacidade_escolar'],
    ['Quantos alunos há por classe?', 'alunos_por_classe'],
    ['Qual é a taxa de reprovação por disciplina?', 'media_por_disciplina'],
    ['Que indicadores estão a vermelho?', 'painel_direccao'],
    ['Quais alunos têm negativa a Matemática na 9.ª A?', 'alunos_negativa_disciplina'],
    ['Os alertas enviados melhoraram os resultados?', 'seguimento_decisoes'],
    ['Quantos alunos têm propinas em atraso?', 'dados_inexistentes'],
    ['Quantos alunos fazem anos este mês?', 'dados_inexistentes'],
    ['Quantos alunos temos?', 'total_alunos'],
  ])('%s → %s', (pergunta, id) => {
    expect(aiMetrics.matchMetric(pergunta)?.id).toBe(id);
  });
});

describe('Tarefas de intervenção do professor', () => {
  test('aceita { professorId } (forma usada pelo controller)', async () => {
    const tables = ['ai_intervention_plans', 'ai_intervention_tasks', 'ai_intervention_audit'];
    const dbMock = { query: jest.fn().mockResolvedValueOnce([tables.map((tableName) => ({ tableName }))]).mockResolvedValueOnce([[]]) };
    const service = createService({ db: dbMock });
    await expect(service.listTeacherTasks({ professorId: 12 })).resolves.toEqual([]);
  });
});

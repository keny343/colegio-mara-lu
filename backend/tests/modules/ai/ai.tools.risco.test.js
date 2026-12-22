const db = require('../../../src/config/database');
const aiTools = require('../../../src/modules/ai/ai.tools');
const aiService = require('../../../src/modules/ai/ai.service');
const systemGuide = require('../../../src/modules/ai/ai.systemGuide');

const professor = { id: 20, role: 'professor' };
const listar = aiTools.TOOLS.find((t) => t.name === 'listar_turmas');

const row = (aluno, matricula, disciplina, periodo, nota, extra = {}) => ({
  turma_id: 1, turma: '10.ª A', classe: 10, matricula_id: matricula, aluno,
  disciplina_id: 5, disciplina, periodo, nota, ...extra,
});

describe('alunos_em_risco', () => {
  afterEach(() => jest.restoreAllMocks());

  test('professor: só os pares turma+disciplina que lecciona; classifica negativas e provas por lançar', async () => {
    jest.spyOn(listar, 'run').mockResolvedValue({ turmas: [{ turma_id: 1, disciplina_id: 5, turma: '10.ª A' }] });
    const query = jest.spyOn(db, 'query').mockResolvedValue([[
      row('Ana', 1, 'Matemática', '1PP', 6), row('Ana', 1, 'Matemática', '1PT', 8),
      row('Beto', 2, 'Matemática', '1PP', 11), row('Beto', 2, 'Matemática', '1PT', 10),
      row('Carla', 3, 'Matemática', '1PP', 15), row('Carla', 3, 'Matemática', '1PT', 16),
      row('Carla', 3, 'Matemática', '2PP', 14),
    ]]);

    const result = await aiTools.alunosEmRisco(professor);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('(m.turma_id = ? AND tp.disciplina_id = ?)');
    expect(params).toEqual([[1], 1, 5]);
    const t = result.turmas[0];
    expect(t.minimo).toBe(10);
    expect(t.alunos_com_negativas).toBe(1);
    expect(t.lista[0]).toEqual({ aluno: 'Ana', negativas: [{ disciplina: 'Matemática', media: 7 }] });
    expect(t.alunos_perto_do_minimo).toBe(1);
    expect(t.provas_por_lancar).toEqual([{ disciplina: 'Matemática (2.º trimestre)', alunos: 1 }]);
  });

  test('turma a que o utilizador não tem acesso é recusada', async () => {
    jest.spyOn(listar, 'run').mockResolvedValue({ turmas: [{ turma_id: 1, disciplina_id: 5 }] });
    const query = jest.spyOn(db, 'query');
    const result = await aiTools.alunosEmRisco(professor, 99);
    expect(result.erro).toBe('sem_permissao');
    expect(query).not.toHaveBeenCalled();
  });

  test('o aluno não tem esta ferramenta', async () => {
    const result = await aiTools.executeTool({ id: 7, role: 'aluno' }, 'general', 'alunos_em_risco', {});
    expect(result.erro).toBe('sem_permissao');
    expect(aiTools.definitionsFor({ id: 7, role: 'aluno' }, 'general').map((d) => d.name)).not.toContain('alunos_em_risco');
  });

  test('«quais alunos estão em risco?» responde com os dados, sem IA', async () => {
    delete process.env.OPENAI_ENABLED;
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue({
      ambito: 'as suas disciplinas',
      turmas: [{
        turma: '10.ª A', minimo: 10, alunos_total: 3, alunos_com_negativas: 1, alunos_perto_do_minimo: 1,
        lista: [{ aluno: 'Ana', negativas: [{ disciplina: 'Matemática', media: 7 }] }], provas_por_lancar: [],
      }],
    });
    const result = await aiService.reply({ assistant: 'general', message: 'Quais alunos estão em risco?', history: [], userRole: 'professor', user: professor });
    expect(result.reply).toContain('**10.ª A** — 1 de 3 aluno(s) com negativas');
    expect(result.reply).toContain('- Ana: Matemática (7)');
  });
});

describe('Guia do sistema por perfil', () => {
  test('o aluno só recebe os menus do portal', () => {
    const guide = systemGuide.commonGuideFor('aluno');
    expect(guide).toContain('«Faltas»');
    expect(guide).not.toContain('/admin');
    expect(guide).not.toContain('/professor');
  });

  test('o coordenador não recebe menus exclusivos do administrador', () => {
    const guide = systemGuide.commonGuideFor('coordenador');
    expect(guide).toContain('/admin/notas');
    expect(guide).not.toContain('/admin/usuarios');
    expect(guide).not.toContain('/admin/assistentes-ia');
  });
});

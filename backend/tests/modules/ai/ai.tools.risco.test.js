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
    // A turma já avaliou o 2.º trimestre (prova parcial da Carla): Ana e Beto estão em atraso.
    expect(t.provas_por_lancar).toEqual([{ disciplina: 'Matemática (2.º trimestre)', alunos: 2 }]);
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

describe('Assistente Institucional — respostas por turma e curso', () => {
  const admin = { id: 1, role: 'admin' };
  const base = {
    ambito: 'as turmas a que tem acesso',
    turmas: [
      { turma: '9.ª A', classe: 9, minimo: 10, alunos_total: 10, alunos_com_negativas: 2, alunos_perto_do_minimo: 0, provas_por_lancar: [],
        negativas_por_disciplina: [{ disciplina: 'Matemática', alunos: 2 }, { disciplina: 'Física', alunos: 1 }],
        se_terminasse_hoje: { sem_negativas: 8, recurso: 1, sem_recurso: 1 },
        lista: [
          { aluno: 'Helder', negativas: [{ disciplina: 'Física', media: 6 }, { disciplina: 'Matemática', media: 7 }, { disciplina: 'Química', media: 9 }], se_terminasse_hoje: 'sem direito a recurso' },
          { aluno: 'Teresa', negativas: [{ disciplina: 'Matemática', media: 9 }], se_terminasse_hoje: 'recurso' },
        ] },
      { turma: '7.ª A', classe: 7, minimo: 10, alunos_total: 10, alunos_com_negativas: 1, alunos_perto_do_minimo: 0, provas_por_lancar: [],
        negativas_por_disciplina: [{ disciplina: 'Matemática', alunos: 1 }], lista: [], se_terminasse_hoje: { sem_negativas: 9, recurso: 1, sem_recurso: 0 } },
    ],
  };

  beforeEach(() => { delete process.env.OPENAI_ENABLED; });
  afterEach(() => jest.restoreAllMocks());

  test('«quantos alunos da 9.ª iriam a recurso?» dá a projecção só da 9.ª', async () => {
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue(base);
    const r = await aiService.reply({ assistant: 'institutional', message: 'Quantos alunos da 9.ª classe iriam a recurso hoje?', history: [], userRole: 'admin', user: admin });
    expect(r.reply).toContain('**9.ª A** — 8 sem negativas · 1 iriam a recurso · 1 sem direito a recurso');
    expect(r.reply).toContain('Sem direito a recurso: Helder (3 negativa(s))');
    expect(r.reply).not.toContain('7.ª A');
    expect(r.reply).toContain('É uma projecção');
  });

  test('«disciplinas com mais negativas» soma as turmas e ordena', async () => {
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue(base);
    const r = await aiService.reply({ assistant: 'institutional', message: 'Quais as disciplinas com mais negativas?', history: [], userRole: 'admin', user: admin });
    expect(r.reply).toContain('1. **Matemática** — 3 aluno(s) (9.ª A: 2, 7.ª A: 1)');
    expect(r.reply).toContain('2. **Física** — 1 aluno(s) (9.ª A: 1)');
  });

  test('o professor não recebe projecção de recurso (só vê as suas disciplinas)', async () => {
    jest.spyOn(aiTools, 'executeTool').mockResolvedValue({ ...base, turmas: base.turmas.map(({ se_terminasse_hoje, ...t }) => t) });
    const r = await aiService.reply({ assistant: 'general', message: 'Quantos alunos iriam a recurso?', history: [], userRole: 'professor', user: professor });
    expect(r.reply).toContain('só vejo as suas disciplinas');
  });
});

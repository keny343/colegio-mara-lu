jest.mock('../../../src/config/database', () => ({ query: jest.fn() }));

const db = require('../../../src/config/database');
const aiTools = require('../../../src/modules/ai/ai.tools');

const aluno = { id: 10, role: 'aluno' };
const professor = { id: 20, role: 'professor' };
const coordenador = { id: 30, role: 'coordenador', curso_coordenado: 'Informática', nivel_coordenado: null };
const admin = { id: 1, role: 'admin' };

const names = (user, assistant) => aiTools.toolsFor(user, assistant).map((tool) => tool.name).sort();

describe('Ferramentas — quem pode usar o quê', () => {
  test('aluno: só os seus dados e informação geral', () => {
    expect(names(aluno, 'general')).toEqual([
      'catalogo_academico',
      'meu_horario',
      'meus_educandos',
      'minha_situacao_academica',
      'minhas_disciplinas',
      'minhas_faltas',
      'minhas_inscricoes',
      'pesquisar_regulamentos',
      'regras_avaliacao',
    ]);
  });

  test('professor: as suas turmas, notas e pauta; nada de contagens globais', () => {
    expect(names(professor, 'general')).toEqual([
      'alunos_em_risco',
      'catalogo_academico',
      'horario',
      'listar_turmas',
      'notas_da_turma',
      'notas_do_aluno',
      'pauta_da_turma',
      'pesquisar_regulamentos',
      'regras_avaliacao',
    ]);
  });

  test('só o administrador tem consultar_registos (no Geral e no Institucional)', () => {
    expect(names(admin, 'institutional')).toContain('consultar_registos');
    expect(names(admin, 'general')).toContain('consultar_registos');
    expect(names(coordenador, 'institutional')).not.toContain('consultar_registos');
    expect(names(professor, 'general')).not.toContain('consultar_registos');
    expect(names(aluno, 'general')).not.toContain('consultar_registos');
  });

  test('as definições seguem o formato da Responses API', () => {
    const [definition] = aiTools.definitionsFor(aluno, 'general');
    expect(definition).toEqual(expect.objectContaining({
      type: 'function',
      name: expect.any(String),
      description: expect.any(String),
      parameters: expect.objectContaining({ type: 'object' }),
    }));
  });
});

describe('Ferramentas — execução segura', () => {
  beforeEach(() => db.query.mockReset());

  test.each([
    [aluno, 'notas_da_turma', { turma_id: 1, disciplina_id: 1 }],
    [aluno, 'estado_inscricao', { nome_aluno: 'Pedro' }],
    [professor, 'minha_situacao_academica', {}],
  ])('recusa a ferramenta %#: sem permissão e sem tocar na base', async (user, name, args) => {
    const result = await aiTools.executeTool(user, 'general', name, args);
    expect(result.erro).toBe('sem_permissao');
    expect(db.query).not.toHaveBeenCalled();
  });

  test('o modelo não consegue usar uma ferramenta de outro assistente', async () => {
    const result = await aiTools.executeTool(admin, 'bi', 'consultar_registos', { entidade: 'alunos', operacao: 'contar' });
    expect(result.erro).toBe('ferramenta_desconhecida');
    expect(db.query).not.toHaveBeenCalled();
  });

  test('administrador no Geral: professores de Física', async () => {
    db.query
      .mockResolvedValueOnce([[{ nome: 'Física' }, { nome: 'Matemática' }]]) // nomes guardados
      .mockResolvedValueOnce([[{ professor: 'Paula', disciplinas_e_turmas: 'Física (Demo 10A)' }]]);
    const result = await aiTools.executeTool(admin, 'general', 'consultar_registos', {
      entidade: 'professores', operacao: 'listar', filtros: { disciplina: 'fisica' },
    });
    expect(result.linhas[0].professor).toBe('Paula');
    // "fisica" (sem acento) é trocado pelo nome guardado antes do filtro.
    expect(db.query.mock.calls[1][1]).toEqual(['%Física%']);
  });

  test('ferramenta inexistente e argumentos inválidos devolvem erro explicável', async () => {
    expect((await aiTools.executeTool(admin, 'institutional', 'apagar_tudo', {})).erro).toBe('ferramenta_desconhecida');
    expect((await aiTools.executeTool(admin, 'institutional', 'consultar_registos', '{não é json')).erro)
      .toBe('argumentos_invalidos');
  });

  test('regras de avaliação incluem as duas escalas', async () => {
    const result = await aiTools.executeTool(aluno, 'general', 'regras_avaliacao', {});
    expect(result.regras.join(' ')).toMatch(/0 a 10/);
    expect(result.regras.join(' ')).toMatch(/0 a 20/);
  });

  test('estado_inscricao por nome: o coordenador só vê inscrições do seu âmbito', async () => {
    db.query.mockResolvedValueOnce([[
      { id: 1, nome: 'Pedro A', serie_nome: '10.ª Informática', nivel: 'medio', curso: 'Informática', ano_letivo: 2026, status: 'pendente' },
      { id: 2, nome: 'Pedro B', serie_nome: '10.ª CFB', nivel: 'medio', curso: 'Ciências Físicas e Biológicas', ano_letivo: 2026, status: 'pendente' },
    ]]);
    const result = await aiTools.executeTool(coordenador, 'general', 'estado_inscricao', { nome_aluno: 'Pedro' });
    expect(result.inscricoes.map((i) => i.numero)).toEqual([1]);
    expect(JSON.stringify(result)).not.toMatch(/email|telefone|cpf|endereco/);
  });

  test('estado_inscricao pede mais informação quando o nome é curto', async () => {
    const result = await aiTools.executeTool(admin, 'general', 'estado_inscricao', { nome_aluno: 'Pe' });
    expect(result.erro).toBe('falta_informacao');
  });

  test('falhas da base viram "indisponível" sem detalhes técnicos', async () => {
    db.query.mockRejectedValueOnce(new Error('ECONNREFUSED 10.0.0.1:4000'));
    const result = await aiTools.executeTool(admin, 'institutional', 'consultar_registos', { entidade: 'alunos', operacao: 'contar' });
    expect(result).toEqual({ erro: 'indisponivel', mensagem: expect.any(String) });
    expect(JSON.stringify(result)).not.toContain('ECONNREFUSED');
  });
});

describe('consultar_registos — sem SQL vindo do modelo', () => {
  beforeEach(() => db.query.mockReset());

  test('conta alunos matriculados da 10.ª classe de Informática com parâmetros', async () => {
    db.query
      .mockResolvedValueOnce([[{ nome: 'Informática' }]])
      .mockResolvedValueOnce([[{ total: 42 }]]);
    const result = await aiTools.executeTool(admin, 'institutional', 'consultar_registos', {
      entidade: 'alunos',
      operacao: 'contar',
      filtros: { classe: 10, curso: 'Informática' },
    });
    expect(result.total).toBe(42);
    const [sql, params] = db.query.mock.calls[1];
    expect(sql).toMatch(/COUNT\(DISTINCT a\.id\)/);
    expect(sql).toMatch(/t\.serie_classe = \? AND c\.nome LIKE \?/);
    expect(params).toEqual([10, '%Informática%']);
  });

  test('um valor malicioso fica dentro do parâmetro, nunca no SQL', () => {
    const { sql, params } = aiTools.buildQuery('turmas', 'listar', { turma: "A'; DROP TABLE alunos; --" });
    expect(sql).not.toMatch(/DROP/);
    expect(params[0]).toContain('DROP TABLE');
  });

  test('curingas de LIKE vindos do modelo são removidos', () => {
    const { params } = aiTools.buildQuery('disciplinas', 'listar', { disciplina: '%_' });
    expect(params).toEqual(['%%']);
  });

  test('recusa filtros que não existem para a entidade e entidades desconhecidas', () => {
    expect(() => aiTools.buildQuery('disciplinas', 'contar', { estado: 'ativa' })).toThrow(/não se aplica/);
    expect(() => aiTools.buildQuery('usuarios', 'listar', {})).toThrow(/não suportada/);
  });

  test('listas têm limite e não incluem contactos', () => {
    for (const entidade of Object.keys(aiTools.ENTITIES)) {
      const { sql } = aiTools.buildQuery(entidade, 'listar', {});
      expect(sql).toMatch(new RegExp(`LIMIT ${aiTools.LIST_LIMIT}$`));
      expect(sql).not.toMatch(/email|telefone|cpf|senha|endereco|nome_mae|nome_pai/);
    }
  });

  test('números inválidos são recusados', () => {
    expect(() => aiTools.buildQuery('alunos', 'contar', { classe: 'dez' })).toThrow(/inválido/);
  });
});

describe('Adaptador de controladores', () => {
  test('converte 403 do controlador em "sem_permissao"', async () => {
    const handler = (req, res) => res.status(403).json({ message: 'Não tem acesso a notas desta turma.' });
    jest.doMock('../../../src/controllers/academicoController', () => ({ pautaFinalTurma: handler }));
    jest.resetModules();
    jest.doMock('../../../src/config/database', () => ({ query: jest.fn() }));
    jest.doMock('../../../src/controllers/academicoController', () => ({ pautaFinalTurma: handler }));
    const tools = require('../../../src/modules/ai/ai.tools');
    const result = await tools.executeTool(professor, 'general', 'pauta_da_turma', { turma_id: 99 });
    expect(result).toEqual({ erro: 'sem_permissao', mensagem: 'Não tem acesso a notas desta turma.' });
  });

  test('passa o utilizador autenticado e os parâmetros ao controlador', async () => {
    const seen = {};
    const handler = (req, res) => { Object.assign(seen, { user: req.user, params: req.params }); res.json({ turma: { id: 5 }, alunos: [] }); };
    jest.resetModules();
    jest.doMock('../../../src/config/database', () => ({ query: jest.fn() }));
    jest.doMock('../../../src/controllers/academicoController', () => ({ pautaFinalTurma: handler }));
    const tools = require('../../../src/modules/ai/ai.tools');
    await tools.executeTool(professor, 'general', 'pauta_da_turma', { turma_id: 5 });
    expect(seen.user).toBe(professor);
    expect(seen.params).toEqual({ turma_id: '5' });
  });
});

describe('Tamanho dos resultados', () => {
  test('resultados grandes são cortados com aviso', () => {
    const text = aiTools.truncate({ linhas: 'x'.repeat(aiTools.MAX_RESULT_CHARS * 2) });
    expect(text.length).toBeLessThanOrEqual(aiTools.MAX_RESULT_CHARS + 200);
    expect(text).toContain('demasiado grande');
  });
});

jest.mock('../../../src/config/database', () => ({
  query: jest.fn(),
}));

const db = require('../../../src/config/database');
const institutional = require('../../../src/modules/ai/ai.institutional');

describe('AI institutional knowledge context', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('builds context from active courses, subjects and evaluation configuration using SELECT only', async () => {
    db.query
      .mockResolvedValueOnce([[
        { nome: 'Informática', descricao: 'Curso técnico' },
      ]])
      .mockResolvedValueOnce([[
        { nome: 'Programação', curso_nome: 'Informática', serie_min: 10, serie_max: 13, disciplina_chave: 1 },
      ]])
      .mockResolvedValueOnce([[
        { serie_classe: 13, curso_nome: 'Informática', exame_nacional: 0, defesa_final: 1 },
      ]]);

    const context = await institutional.getInstitutionalContext();

    expect(context).toContain('Informática');
    expect(context).toContain('Programação');
    expect(context).toContain('Defesa Final');
    expect(context).toContain('70% da média da escola');
    expect(db.query).toHaveBeenCalledTimes(3);
    for (const [sql] of db.query.mock.calls) {
      expect(sql.trim()).toMatch(/^SELECT/i);
      expect(sql).not.toMatch(/\b(alunos|notas|usuarios|matriculas)\b/i);
    }
  });

  test('continues with explicit unavailable notices if an institutional table cannot be read', async () => {
    db.query
      .mockRejectedValueOnce(Object.assign(new Error('missing table'), { code: 'ER_NO_SUCH_TABLE' }))
      .mockResolvedValueOnce([[]])
      .mockRejectedValueOnce(new Error('database unavailable'));

    const context = await institutional.getInstitutionalContext();

    expect(context).toContain('CATÁLOGO ACTUAL DE CURSOS:');
    expect(context).toContain('Indisponível nesta consulta');
    expect(context).toContain('não presumir se existe exame ou defesa');
  });

  test('provides role-specific guidance without allowing disclosure of individual student data', () => {
    expect(institutional.buildRoleGuidance('aluno')).toContain('dados de outros alunos');
    expect(institutional.buildRoleGuidance('professor')).toContain('notas individuais');
    expect(institutional.buildRoleGuidance('admin')).toContain('não exponhas dados pessoais');
  });
});

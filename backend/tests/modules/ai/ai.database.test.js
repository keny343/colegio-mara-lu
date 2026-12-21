jest.mock('../../../src/config/analyticsDatabase', () => ({
  isConfigured: jest.fn(() => true),
  query: jest.fn(),
}));

const analyticsDb = require('../../../src/config/analyticsDatabase');
const database = require('../../../src/modules/ai/ai.database');

const schema = {
  database: 'defaultdb',
  tables: [
    {
      name: 'alunos',
      fields: [
        { name: 'id', type: 'int', key: 'PRI' },
        { name: 'nome', type: 'varchar(120)', key: null },
        { name: 'ativo', type: 'tinyint', key: null },
      ],
    },
    {
      name: 'matriculas',
      fields: [
        { name: 'id', type: 'int', key: 'PRI' },
        { name: 'aluno_id', type: 'int', key: 'MUL' },
      ],
    },
  ],
  relations: [{ from: 'matriculas.aluno_id', to: 'alunos.id' }],
};

describe('AI read-only database gateway', () => {
  beforeEach(() => jest.clearAllMocks());

  test('discovers all visible tables and columns while excluding credential fields', async () => {
    analyticsDb.query
      .mockResolvedValueOnce([[{ databaseName: 'defaultdb' }]])
      .mockResolvedValueOnce([[
        { tableName: 'alunos', columnName: 'id', columnType: 'int', isNullable: 'NO', columnKey: 'PRI' },
        { tableName: 'alunos', columnName: 'nome', columnType: 'varchar(120)', isNullable: 'NO', columnKey: '' },
        { tableName: 'usuarios', columnName: 'password_hash', columnType: 'varchar(255)', isNullable: 'NO', columnKey: '' },
      ]])
      .mockResolvedValueOnce([[]]);

    const result = await database.getDatabaseSchema();

    expect(result.database).toBe('defaultdb');
    expect(result.tables).toHaveLength(1);
    expect(result.tables[0].name).toBe('alunos');
    expect(result.tables[0].fields.map((field) => field.name)).toEqual(['id', 'nome']);
  });

  test('rejects write operations, comments, secret columns and unapproved tables', () => {
    expect(() => database.validateReadOnlySql('DELETE FROM alunos', schema)).toThrow(/SELECT/);
    expect(() => database.validateReadOnlySql('SELECT * FROM alunos; DROP TABLE alunos', schema)).toThrow();
    expect(() => database.validateReadOnlySql('SELECT password_hash FROM alunos', schema)).toThrow(/sensível/);
    expect(() => database.validateReadOnlySql('SELECT * FROM mysql.user', schema)).toThrow();
    expect(() => database.validateReadOnlySql('SELECT * FROM desconhecida', schema)).toThrow(/não pertence/);
  });

  test('accepts SELECT only against known tables and applies a maximum row limit', () => {
    expect(database.validateReadOnlySql('SELECT a.id FROM alunos a', schema))
      .toBe('SELECT a.id FROM alunos a LIMIT 100');
    expect(database.validateReadOnlySql('SELECT id FROM alunos LIMIT 500', schema))
      .toBe('SELECT id FROM alunos LIMIT 100');
  });

  test('rejects cross-database access and locking clauses', () => {
    expect(() => database.validateReadOnlySql('SELECT * FROM outra_base.alunos', schema)).toThrow(/outra base/);
    expect(() => database.validateReadOnlySql('SELECT * FROM alunos FOR UPDATE', schema)).toThrow();
  });

  test('executes only the validated query and redacts sensitive result columns', async () => {
    analyticsDb.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[
        { total: 3, password_hash: 'must-not-escape' },
      ]]);

    const result = await database.executeReadOnlySql('SELECT COUNT(*) AS total FROM alunos', schema);

    expect(analyticsDb.query).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ sql: expect.stringMatching(/^EXPLAIN SELECT/) })
    );
    expect(result.rows).toEqual([{ total: 3 }]);
    expect(result.sql).toContain('LIMIT 100');
  });

  test('recognises professor synonyms and filters users by professor role', async () => {
    const schemaWithUsers = {
      ...schema,
      tables: [
        ...schema.tables,
        { name: 'usuarios', fields: [
          { name: 'id', type: 'int', key: 'PRI' },
          { name: 'role', type: 'varchar(30)', key: null },
        ] },
      ],
    };
    analyticsDb.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 12 }]]);

    const result = await database.countTableFromQuestion('Quantos professores temos?', schemaWithUsers);

    expect(result).toEqual({ table: 'usuarios', role: 'professor', total: 12 });
    expect(analyticsDb.query).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        sql: expect.stringContaining("EXPLAIN SELECT COUNT(*) AS total FROM `usuarios` WHERE `role` = 'professor'")
      })
    );
  });

  test('maps a natural-language count question to a table discovered in the schema', async () => {
    analyticsDb.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 3003 }]]);

    const result = await database.countTableFromQuestion('Quantos alunos temos?', schema);

    expect(result).toEqual({ table: 'alunos', role: null, total: 3003 });
    expect(analyticsDb.query).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ sql: expect.stringMatching(/^EXPLAIN SELECT COUNT/) })
    );
  });

  test('recusa pedidos de contagem de várias entidades em vez de devolver um total parcial', async () => {
    const schemaWithUsers = {
      ...schema,
      tables: [
        ...schema.tables,
        { name: 'usuarios', fields: [
          { name: 'id', type: 'int', key: 'PRI' },
          { name: 'role', type: 'varchar(30)', key: null },
        ] },
      ],
    };

    const result = await database.countTableFromQuestion(
      'Quantos alunos temos e quantos professores existem?',
      schemaWithUsers
    );

    expect(result).toBeNull();
    expect(analyticsDb.query).not.toHaveBeenCalled();
  });
});

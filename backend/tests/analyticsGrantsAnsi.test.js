jest.mock('../src/config/analyticsDatabase', () => ({ query: jest.fn() }));

const analyticsDb = require('../src/config/analyticsDatabase');
const { analyzeGrants, verifyPrivileges } = require('../src/services/analyticsAuditService');

// Formato real devolvido pelo Aiven (sql_mode ANSI → identificadores com aspas duplas).
const BEFORE = [
  'GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, RELOAD, PROCESS, REFERENCES, INDEX, ALTER, SHOW DATABASES, CREATE TEMPORARY TABLES, LOCK TABLES, EXECUTE, REPLICATION SLAVE, REPLICATION CLIENT, CREATE VIEW, SHOW VIEW, CREATE ROUTINE, ALTER ROUTINE, CREATE USER, EVENT, TRIGGER ON *.* TO "colegio_bi"@"%" WITH GRANT OPTION',
  'GRANT REPLICATION_APPLIER,ROLE_ADMIN ON *.* TO "colegio_bi"@"%" WITH GRANT OPTION',
  'REVOKE INSERT, UPDATE, DELETE, CREATE, DROP, REFERENCES, INDEX, ALTER, CREATE TEMPORARY TABLES, LOCK TABLES, EXECUTE, CREATE VIEW, SHOW VIEW, CREATE ROUTINE, ALTER ROUTINE, EVENT, TRIGGER ON "mysql".* FROM "colegio_bi"@"%"',
  'REVOKE INSERT, UPDATE, DELETE, CREATE, DROP, REFERENCES, INDEX, ALTER, CREATE TEMPORARY TABLES, LOCK TABLES, EXECUTE, CREATE VIEW, SHOW VIEW, CREATE ROUTINE, ALTER ROUTINE, EVENT, TRIGGER ON "sys".* FROM "colegio_bi"@"%"',
];

describe('SHOW GRANTS com aspas duplas (Aiven / sql_mode ANSI)', () => {
  beforeEach(() => jest.resetAllMocks());

  test('a conta com privilégios globais e GRANT OPTION é "insecure" e as linhas REVOKE não são tratadas como ilegíveis', () => {
    const result = analyzeGrants(BEFORE);
    expect(result.status).toBe('insecure');
    expect(result.violations).toEqual(expect.arrayContaining([
      'GRANT_OPTION', 'GLOBAL_SELECT', 'PRIVILEGE_INSERT', 'PRIVILEGE_CREATE_USER', 'PRIVILEGE_ROLE_ADMIN',
    ]));
    expect(result.violations).not.toContain('UNPARSEABLE_GRANT');
  });

  test('USAGE + SELECT em "defaultdb".* é verificado', () => {
    const result = analyzeGrants([
      'GRANT USAGE ON *.* TO "colegio_bi"@"%"',
      'GRANT SELECT ON "defaultdb".* TO "colegio_bi"@"%"',
    ]);
    expect(result).toMatchObject({ status: 'verified', violations: [] });
  });

  test('revogações parciais que sobram depois da correcção não impedem o "verified"', () => {
    const result = analyzeGrants([
      'GRANT USAGE ON *.* TO "colegio_bi"@"%"',
      'GRANT SELECT ON "defaultdb".* TO "colegio_bi"@"%"',
      BEFORE[2],
      BEFORE[3],
    ]);
    expect(result.status).toBe('verified');
  });

  test('SELECT por tabela e por coluna com aspas duplas é aceite', () => {
    const result = analyzeGrants([
      'GRANT USAGE ON *.* TO "colegio_bi"@"%"',
      'GRANT SELECT ON "defaultdb"."notas" TO "colegio_bi"@"%"',
      'GRANT SELECT ("id", "nome") ON "defaultdb"."alunos" TO "colegio_bi"@"%"',
    ]);
    expect(result.status).toBe('verified');
  });

  test('SELECT noutra base continua a ser recusado', () => {
    const result = analyzeGrants([
      'GRANT USAGE ON *.* TO "colegio_bi"@"%"',
      'GRANT SELECT ON "mysql".* TO "colegio_bi"@"%"',
    ]);
    expect(result.status).toBe('insecure');
    expect(result.violations).toContain('SELECT_OTHER_DATABASE');
  });

  test('um GRANT extra continua a tornar a conta insegura mesmo com REVOKEs presentes', () => {
    const result = analyzeGrants([
      'GRANT USAGE ON *.* TO "colegio_bi"@"%"',
      'GRANT SELECT, DELETE ON "defaultdb".* TO "colegio_bi"@"%"',
      BEFORE[2],
    ]);
    expect(result.status).toBe('insecure');
    expect(result.violations).toContain('PRIVILEGE_DELETE');
  });

  test('role grant com aspas duplas não expandida fica "unverified"', () => {
    expect(analyzeGrants(['GRANT "leitura"@"%" TO "colegio_bi"@"%"']).status).toBe('unverified');
  });

  test('role activa com aspas duplas usa SHOW GRANTS ... USING', async () => {
    analyticsDb.query
      .mockResolvedValueOnce([[{ roles: '"leitura"@"%"' }]])
      .mockResolvedValueOnce([[
        { g: 'GRANT USAGE ON *.* TO "colegio_bi"@"%"' },
        { g: 'GRANT SELECT ON "defaultdb".* TO "leitura"@"%"' },
      ]]);
    const result = await verifyPrivileges();
    expect(analyticsDb.query).toHaveBeenLastCalledWith('SHOW GRANTS FOR CURRENT_USER() USING "leitura"@"%"');
    expect(result.status).toBe('verified');
  });
});
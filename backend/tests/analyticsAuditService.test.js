jest.mock('../src/config/analyticsDatabase', () => ({
  query: jest.fn(),
  isConfigured: jest.fn(() => true),
}));

const analyticsDb = require('../src/config/analyticsDatabase');
const service = require('../src/services/analyticsAuditService');

describe('analyticsAuditService', () => {
  beforeEach(() => jest.clearAllMocks());

  test('confirma que a ligação está em defaultdb e que os privilégios são read-only', async () => {
    analyticsDb.query
      .mockResolvedValueOnce([[
        { databaseName: 'defaultdb', mysqlVersion: '8.4.13', currentUser: 'colegio_bi@%' },
      ]])
      .mockResolvedValueOnce([[{ roles: 'NONE' }]])
      .mockResolvedValueOnce([[
        { grants: 'GRANT SELECT ON `defaultdb`.* TO `colegio_bi`@`%`' },
      ]]);

    await expect(service.getConnectionInfo()).resolves.toEqual({
      database: 'defaultdb',
      mysqlVersion: '8.4.13',
      account: 'colegio_bi',
      access: 'read-only',
      privileges: {
        status: 'verified',
        violations: [],
        grants: [{ privileges: ['SELECT'], scope: 'defaultdb.*' }],
      },
    });
  });

  test('rejeita uma ligação direccionada para outra base', async () => {
    analyticsDb.query.mockResolvedValueOnce([[
      { databaseName: 'colegio_mara_lu', mysqlVersion: '8.4.13' },
    ]]);
    await expect(service.getConnectionInfo()).rejects.toMatchObject({
      code: 'ANALYTICS_WRONG_DATABASE',
    });
  });

  test('consulta os períodos com uma instrução SELECT', async () => {
    analyticsDb.query.mockResolvedValueOnce([[]]);
    await service.getPeriods();
    expect(analyticsDb.query).toHaveBeenCalledWith(
      expect.stringMatching(/^SELECT[\s\S]*FROM notas[\s\S]*GROUP BY periodo/i)
    );
  });

  test('limita a amostra a no máximo 100 registos', async () => {
    analyticsDb.query.mockResolvedValueOnce([[]]);
    await service.getSampleNotes(10000);
    expect(analyticsDb.query).toHaveBeenCalledWith(
      expect.stringMatching(/LIMIT 100$/)
    );
  });

  test('consulta a configuração com LEFT JOIN aos cursos', async () => {
    analyticsDb.query.mockResolvedValueOnce([[]]);
    await service.getEvaluationConfig();
    expect(analyticsDb.query).toHaveBeenCalledWith(
      expect.stringMatching(/FROM config_avaliacao ca LEFT JOIN cursos/i)
    );
  });
});

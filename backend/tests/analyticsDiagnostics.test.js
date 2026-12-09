jest.mock('mysql2/promise', () => ({ createConnection: jest.fn() }));

const { runDiagnostics } = require('../src/services/analyticsDiagnosticsService');
const { getSafeDatabaseErrorDetails } = require('../src/utils/safeDbError');

const PASSWORD = 'S3gredo!Muito-Secreto';
const CA = '-----BEGIN CERTIFICATE-----\nMIIBabc\n-----END CERTIFICATE-----';
const baseEnv = {
  DB_ANALYTICS_HOST: 'mysql-teste.aivencloud.com',
  DB_ANALYTICS_PORT: '12345',
  DB_ANALYTICS_USER: 'colegio_bi',
  DB_ANALYTICS_PASSWORD: PASSWORD,
  DB_ANALYTICS_SSL_CA: CA.replace(/\n/g, '\\n'),
  NODE_ENV: 'production',
};

const accessDenied = () => Object.assign(
  new Error(`Access denied for user 'colegio_bi'@'74.220.48.29' (using password: YES) ${PASSWORD}`),
  { code: 'ER_ACCESS_DENIED_ERROR', errno: 1045, sqlState: '28000', fatal: true }
);

function fakeConnection({ tableErrors = {}, database = 'defaultdb', grants } = {}) {
  const connection = {
    end: jest.fn().mockResolvedValue(),
    query: jest.fn(async (sql) => {
      if (/^SELECT 1 AS ok/.test(sql)) return [[{ ok: 1 }]];
      if (/DATABASE\(\) AS databaseName/.test(sql)) {
        return [[{ databaseName: database, sessionUser: 'colegio_bi@74.220.48.29', matchedAccount: 'colegio_bi@%', mysqlVersion: '8.4.13' }]];
      }
      if (/SHOW SESSION STATUS/.test(sql)) {
        return [[{ Variable_name: 'Ssl_cipher', Value: 'TLS_AES_256_GCM_SHA384' }, { Variable_name: 'Ssl_version', Value: 'TLSv1.3' }]];
      }
      if (/CURRENT_ROLE/.test(sql)) return [[{ roles: null }]];
      if (/SHOW GRANTS/.test(sql)) {
        return [(grants || [
          'GRANT USAGE ON *.* TO `colegio_bi`@`%`',
          'GRANT SELECT ON `defaultdb`.* TO `colegio_bi`@`%`',
        ]).map((g) => ({ g }))];
      }
      const table = (sql.match(/FROM `([a-z_]+)`/) || [])[1];
      if (table && tableErrors[table]) throw tableErrors[table];
      return [[{ 1: 1 }]];
    }),
  };
  return connection;
}

describe('diagnóstico da ligação analítica', () => {
  test('configuração incompleta não tenta ligar', async () => {
    const createConnection = jest.fn();
    const result = await runDiagnostics({ env: { ...baseEnv, DB_ANALYTICS_PASSWORD: '' }, createConnection });
    expect(createConnection).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.config.configurationError).toBe('ANALYTICS_DB_NOT_CONFIGURED');
    expect(result.stages[0]).toMatchObject({ name: 'config', ok: false });
  });

  test('ligação correcta devolve identidade, TLS, privilégios e tabelas', async () => {
    const connection = fakeConnection();
    const result = await runDiagnostics({ env: baseEnv, createConnection: jest.fn().mockResolvedValue(connection) });

    expect(result.ok).toBe(true);
    expect(result.connection).toEqual({
      connected: true,
      database: 'defaultdb',
      mysqlVersion: '8.4.13',
      authenticatedUser: 'colegio_bi',
      matchedAccountHost: '%',
      clientHost: '74.220.48.29',
      sslEnabled: true,
      sslProtocol: 'TLSv1.3',
    });
    expect(result.privileges.status).toBe('verified');
    expect(result.tables).toHaveLength(9);
    expect(result.tables.every((t) => t.ok)).toBe(true);
    expect(connection.end).toHaveBeenCalled();
  });

  test('usa uma ligação nova com o CA com quebras de linha reais e TLS verificado', async () => {
    const createConnection = jest.fn().mockResolvedValue(fakeConnection());
    await runDiagnostics({ env: baseEnv, createConnection });
    const options = createConnection.mock.calls[0][0];
    expect(options.ssl).toEqual({ rejectUnauthorized: true, ca: CA });
    expect(options.database).toBe('defaultdb');
    expect(options.user).toBe('colegio_bi');
  });

  test('erro 1045 é classificado, dá orientação e nunca expõe a palavra-passe', async () => {
    const result = await runDiagnostics({ env: baseEnv, createConnection: jest.fn().mockRejectedValue(accessDenied()) });
    expect(result.ok).toBe(false);
    const connect = result.stages.find((s) => s.name === 'connect');
    expect(connect.ok).toBe(false);
    expect(connect.error).toMatchObject({ code: 'ER_ACCESS_DENIED_ERROR', errno: 1045, sqlState: '28000' });
    expect(result.hints.join(' ')).toMatch(/mesmo serviço Aiven/);
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    expect(JSON.stringify(result)).not.toContain('MIIBabc');
  });

  test('palavra-passe com espaço no fim: a segunda tentativa prova a causa', async () => {
    const createConnection = jest.fn()
      .mockRejectedValueOnce(accessDenied())
      .mockResolvedValueOnce({ end: jest.fn().mockResolvedValue() });
    const env = { ...baseEnv, DB_ANALYTICS_PASSWORD: `${PASSWORD}\n` };
    const result = await runDiagnostics({ env, createConnection });

    expect(createConnection).toHaveBeenCalledTimes(2);
    expect(createConnection.mock.calls[1][0].password).toBe(PASSWORD);
    expect(result.config.passwordHasEdgeWhitespace).toBe(true);
    expect(result.config.trimmedPasswordConnects).toBe(true);
    expect(result.hints[0]).toMatch(/sem espaços nas extremidades/);
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
  });

  test('sem espaços na palavra-passe não faz segunda tentativa', async () => {
    const createConnection = jest.fn().mockRejectedValue(accessDenied());
    await runDiagnostics({ env: baseEnv, createConnection });
    expect(createConnection).toHaveBeenCalledTimes(1);
  });

  test('detecta palavra-passe entre aspas sem a revelar', async () => {
    const env = { ...baseEnv, DB_ANALYTICS_PASSWORD: `"${PASSWORD}"` };
    const result = await runDiagnostics({ env, createConnection: jest.fn().mockRejectedValue(accessDenied()) });
    expect(result.config.passwordWrappedInQuotes).toBe(true);
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
  });

  test.each([
    ['ENOTFOUND', /DNS/],
    ['ETIMEDOUT', /IPs permitidos/],
    ['SELF_SIGNED_CERT_IN_CHAIN', /DB_ANALYTICS_SSL_CA/],
    ['HANDSHAKE_SSL_ERROR', /DB_ANALYTICS_SSL_CA/],
    ['ER_DBACCESS_DENIED_ERROR', /defaultdb/],
  ])('classifica %s', async (code, pattern) => {
    const error = Object.assign(new Error('falha'), { code });
    const result = await runDiagnostics({ env: baseEnv, createConnection: jest.fn().mockRejectedValue(error) });
    expect(result.hints.join(' ')).toMatch(pattern);
  });

  test('tabela sem permissão degrada o resultado e indica o GRANT em falta', async () => {
    const denied = Object.assign(new Error('SELECT command denied'), { code: 'ER_TABLEACCESS_DENIED_ERROR', errno: 1142 });
    const connection = fakeConnection({ tableErrors: { faltas: denied } });
    const result = await runDiagnostics({ env: baseEnv, createConnection: jest.fn().mockResolvedValue(connection) });
    expect(result.ok).toBe(false);
    expect(result.tables.find((t) => t.table === 'faltas')).toMatchObject({ ok: false, errno: 1142 });
    expect(result.hints.join(' ')).toMatch(/Conceda SELECT a colegio_bi em defaultdb\.faltas/);
    expect(connection.end).toHaveBeenCalled();
  });

  test('conta com privilégios a mais não fica "ok"', async () => {
    const connection = fakeConnection({
      grants: ['GRANT USAGE ON *.* TO `colegio_bi`@`%`', 'GRANT SELECT, INSERT ON `defaultdb`.* TO `colegio_bi`@`%`'],
    });
    const result = await runDiagnostics({ env: baseEnv, createConnection: jest.fn().mockResolvedValue(connection) });
    expect(result.privileges.status).toBe('insecure');
    expect(result.ok).toBe(false);
    expect(result.hints.join(' ')).toMatch(/PRIVILEGE_INSERT/);
  });

  test('sessão noutra base é assinalada', async () => {
    const connection = fakeConnection({ database: 'outra' });
    const result = await runDiagnostics({ env: baseEnv, createConnection: jest.fn().mockResolvedValue(connection) });
    expect(result.hints.join(' ')).toMatch(/em vez de defaultdb/);
  });

  test('só executa consultas de leitura', async () => {
    const connection = fakeConnection();
    await runDiagnostics({ env: baseEnv, createConnection: jest.fn().mockResolvedValue(connection) });
    for (const [sql] of connection.query.mock.calls) {
      expect(sql).toMatch(/^(SELECT|SHOW)\b/);
    }
  });
});

describe('getSafeDatabaseErrorDetails', () => {
  test('remove palavras-passe, certificados e segredos conhecidos', () => {
    const error = Object.assign(
      new Error(`password=abc123 ${CA} segredo-conhecido-123`),
      { code: 'X', errno: 7 }
    );
    const safe = getSafeDatabaseErrorDetails(error, ['segredo-conhecido-123']);
    expect(safe.message).not.toContain('abc123');
    expect(safe.message).not.toContain('MIIBabc');
    expect(safe.message).not.toContain('segredo-conhecido-123');
    expect(safe).toMatchObject({ code: 'X', errno: 7 });
  });

  test('ignora segredos curtos para não destruir a mensagem', () => {
    expect(getSafeDatabaseErrorDetails(new Error('ligação a falhou'), ['a']).message).toBe('ligação a falhou');
  });

  test('devolve null sem erro', () => {
    expect(getSafeDatabaseErrorDetails(null)).toBeNull();
  });
});
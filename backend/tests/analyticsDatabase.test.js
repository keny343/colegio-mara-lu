const analyticsDb = require('../src/config/analyticsDatabase');

const base = {
  host: 'db.example.com',
  port: '4000',
  password: 'x',
  ca: '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----',
  production: true,
};

describe('Conta da ligação analítica', () => {
  test('aceita colegio_bi', () => {
    expect(analyticsDb.validateSettings({ ...base, user: 'colegio_bi' })).toBeNull();
  });

  test('aceita colegio_bi com o prefixo de cluster do TiDB Cloud', () => {
    expect(analyticsDb.validateSettings({ ...base, user: '4fKq2abc.colegio_bi' })).toBeNull();
    expect(analyticsDb.analyticsBaseUser('4fKq2abc.colegio_bi')).toBe('colegio_bi');
  });

  test.each(['root', '4fKq2abc.root', 'colegio_bi_admin', 'x.y.colegio_bi'])(
    'recusa a conta %s',
    (user) => {
      expect(analyticsDb.validateSettings({ ...base, user })).toBe('ANALYTICS_FORBIDDEN_USER');
    }
  );

  test('em produção continua a exigir o certificado CA', () => {
    expect(analyticsDb.validateSettings({ ...base, user: 'colegio_bi', ca: '' }))
      .toBe('ANALYTICS_TLS_CA_REQUIRED');
  });
});

const { getEngineDiagnostics } = require('../../../src/modules/ai/ai.controller');

function mockRes() {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

describe('GET /api/assistants/engine/diagnostics', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
  });

  test('modo de demonstração responde 200 com estado mock', async () => {
    process.env.OPENAI_ENABLED = 'false';
    const res = mockRes();
    await getEngineDiagnostics({ query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data.status).toBe('mock');
  });

  test('modelo inexistente no fornecedor devolve 503 degradado sem expor a chave', async () => {
    process.env.OPENAI_ENABLED = 'true';
    process.env.OPENAI_API_KEY = 'sk-nao-mostrar';
    process.env.OPENAI_MODEL = 'gpt-6-luna';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404 });
    const res = mockRes();
    await getEngineDiagnostics({ query: { probe: '1' } }, res);
    const body = res.json.mock.calls[0][0];
    expect(res.status).toHaveBeenCalledWith(503);
    expect(body.data.status).toBe('degraded');
    expect(body.data.engine.provider.code).toBe('OPENAI_MODEL_NOT_FOUND');
    expect(JSON.stringify(body)).not.toContain('sk-nao-mostrar');
  });
});

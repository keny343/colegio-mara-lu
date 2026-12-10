const express = require('express');
const http = require('http');

jest.mock('../src/config/database', () => ({
  query: jest.fn(),
}));

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(),
}));

const db = require('../src/config/database');
const { createClient } = require('@supabase/supabase-js');
const healthRouter = require('../src/routes/health');

describe('health endpoints', () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_KEY = 'test-service-key';

    const app = express();
    app.use(healthRouter);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    jest.clearAllMocks();
    db.query.mockResolvedValue([[{ 1: 1 }], []]);
    createClient.mockReturnValue({
      storage: {
        from: jest.fn(() => ({
          list: jest.fn().mockResolvedValue({ data: [], error: null }),
        })),
      },
    });
  });

  test('GET /health/live responde sem consultar dependências', async () => {
    const response = await fetch(`${baseUrl}/health/live`);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe('ok');
    expect(db.query).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
  });

  test('GET /health/ready confirma MySQL e Supabase Storage', async () => {
    const response = await fetch(`${baseUrl}/health/ready`);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe('ok');
    expect(body.checks.database.status).toBe('ok');
    expect(body.checks.supabaseStorage.status).toBe('ok');
    expect(db.query).toHaveBeenCalledWith('SELECT 1');
    expect(createClient).toHaveBeenCalledWith(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_KEY,
      expect.any(Object)
    );
  });

  test('GET /health/ready responde 503 quando o MySQL falha', async () => {
    db.query.mockRejectedValueOnce(new Error('database unavailable'));

    const response = await fetch(`${baseUrl}/health/ready`);
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.status).toBe('degraded');
    expect(body.checks.database.status).toBe('unavailable');
  });

  test('GET /health/ready responde 503 quando o Storage falha', async () => {
    createClient.mockReturnValueOnce({
      storage: {
        from: jest.fn(() => ({
          list: jest.fn().mockResolvedValue({
            data: null,
            error: new Error('storage unavailable'),
          }),
        })),
      },
    });

    const response = await fetch(`${baseUrl}/health/ready`);
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.status).toBe('degraded');
    expect(body.checks.supabaseStorage.status).toBe('unavailable');
  });

  test('GET /health mantém o campo database para compatibilidade', async () => {
    const response = await fetch(`${baseUrl}/health`);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.database).toBe('ok');
    expect(body.checks.supabaseStorage.status).toBe('ok');
  });
});

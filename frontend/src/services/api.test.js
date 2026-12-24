import api, { isAuthUrl, isWarmingUp } from './api';

jest.mock('axios', () => {
  const handlers = {};
  const instance = {
    defaults: {},
    interceptors: {
      request: { use: (fn) => { handlers.request = fn; } },
      response: { use: (ok, err) => { handlers.responseOk = ok; handlers.responseErr = err; } },
    },
    get: jest.fn(),
    post: jest.fn(),
  };
  // Expõe os handlers reais registados por api.js (imunes ao resetMocks do react-scripts).
  instance.__handlers = handlers;
  return { __esModule: true, default: { create: () => instance } };
});

function responseErrorHandler() {
  return api.__handlers.responseErr;
}

function dispararErro(error) {
  const result = responseErrorHandler()(error);
  if (result && typeof result.catch === 'function') result.catch(() => {});
  return result;
}

function eventosSessionExpired() {
  return dispatchSpy.mock.calls
    .filter(([e]) => e && e.type === 'auth:session-expired')
    .map(([e]) => e.type);
}

let dispatchSpy;

beforeEach(() => {
  dispatchSpy = jest.spyOn(window, 'dispatchEvent');
});

afterEach(() => {
  dispatchSpy.mockRestore();
});

describe('isAuthUrl', () => {
  test('identifica apenas rotas de autenticação', () => {
    expect(isAuthUrl('/auth/login')).toBe(true);
    expect(isAuthUrl('/auth/logout')).toBe(true);
    expect(isAuthUrl('/auth/perfil')).toBe(true);
    expect(isAuthUrl('/auth/perfil/foto')).toBe(true);
    expect(isAuthUrl('/alunos')).toBe(false);
    expect(isAuthUrl('/admin/dashboard')).toBe(false);
    expect(isAuthUrl('/admin/inscricoes/1/status')).toBe(false);
    expect(isAuthUrl(null)).toBe(false);
  });
});

describe('Interceptor de resposta — nunca confundir erro com logout', () => {
  test('401 em endpoint protegido → sessão expirada', () => {
    dispararErro({ response: { status: 401 }, config: { url: '/alunos' } });
    expect(eventosSessionExpired()).toHaveLength(1);
  });

  test('401 em /auth/perfil (sem sessão) → NÃO dispara logout', () => {
    dispararErro({ response: { status: 401 }, config: { url: '/auth/perfil' } });
    expect(eventosSessionExpired()).toHaveLength(0);
  });

  test('401 no login (credenciais erradas) → NÃO dispara logout', () => {
    dispararErro({ response: { status: 401 }, config: { url: '/auth/login' } });
    expect(eventosSessionExpired()).toHaveLength(0);
  });

  test('erro de rede → NÃO dispara logout', () => {
    dispararErro({ request: {}, config: { url: '/alunos' } });
    expect(eventosSessionExpired()).toHaveLength(0);
  });

  test('500 e 403 → NÃO dispara logout', () => {
    dispararErro({ response: { status: 500 }, config: { url: '/alunos' } });
    dispararErro({ response: { status: 403 }, config: { url: '/alunos' } });
    expect(eventosSessionExpired()).toHaveLength(0);
  });

  test('erro sem response e sem config (edge) → NÃO dispara logout', () => {
    dispararErro({ message: 'algo' });
    expect(eventosSessionExpired()).toHaveLength(0);
  });
});
describe('servidor a arrancar (Render a acordar)', () => {
  const html = { 'content-type': 'text/html' };
  test('503/502/504 em HTML repetem-se; 503 em JSON é resposta da aplicação', () => {
    expect(isWarmingUp({ response: { status: 503, headers: html }, config: { url: '/auth/login', method: 'post' } })).toBe(true);
    expect(isWarmingUp({ response: { status: 502, headers: {} }, config: { url: '/alunos', method: 'get' } })).toBe(true);
    expect(isWarmingUp({ response: { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } }, config: { url: '/assistants/bi/painel', method: 'get' } })).toBe(false);
    expect(isWarmingUp({ response: { status: 500, headers: html }, config: { url: '/alunos' } })).toBe(false);
  });

  test('sem resposta: repete leituras e o login, nunca outros envios', () => {
    expect(isWarmingUp({ request: {}, config: { url: '/alunos', method: 'get' } })).toBe(true);
    expect(isWarmingUp({ request: {}, config: { url: '/auth/login', method: 'post' } })).toBe(true);
    expect(isWarmingUp({ request: {}, config: { url: '/assistants/general/messages', method: 'post' } })).toBe(false);
    expect(isWarmingUp({ message: 'sem config' })).toBe(false);
  });

  test('pedido cancelado ao mudar de página não mostra o aviso do servidor', () => {
    expect(isWarmingUp({ code: 'ERR_CANCELED', config: { url: '/portal', method: 'get' } })).toBe(false);
    const ctrl = new AbortController();
    ctrl.abort();
    expect(isWarmingUp({ request: {}, config: { url: '/portal', method: 'get', signal: ctrl.signal } })).toBe(false);
  });
});

describe('aviso do servidor: sem falsos alarmes', () => {
  const avisos = () => dispatchSpy.mock.calls.filter(([e]) => e && e.type === 'server:warming').length;
  const prontos = () => dispatchSpy.mock.calls.filter(([e]) => e && e.type === 'server:ready').length;

  test('uma falha isolada repete-se em silêncio (sem aviso)', async () => {
    api.request = jest.fn().mockResolvedValue({ data: [] });
    await responseErrorHandler()({ request: {}, config: { url: '/notificacoes', method: 'get' } });
    expect(api.request).toHaveBeenCalledTimes(1);
    expect(avisos()).toBe(0);
    delete api.request;
  });

  test('se o servidor responde com outro erro (ex.: 401), o aviso desaparece', async () => {
    api.request = jest.fn(() => new Promise(() => {}));
    // 2.ª falha seguida → mostra o aviso
    responseErrorHandler()({ request: {}, config: { url: '/alunos', method: 'get', __tentativa: 1 } });
    expect(avisos()).toBe(1);
    // outro pedido recebe um 401: o servidor está acordado
    dispararErro({ response: { status: 401 }, config: { url: '/alunos' } });
    expect(prontos()).toBeGreaterThan(0);
    delete api.request;
  });
});

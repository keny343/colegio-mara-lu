import axios from 'axios';

const api = axios.create({
  baseURL: process.env.REACT_APP_API_URL ? `${process.env.REACT_APP_API_URL}/api` : '/api',
  withCredentials: true,
  timeout: 30000,
});

const AUTH_URLS = ['/auth/login', '/auth/logout', '/auth/perfil'];

export function isAuthUrl(url) {
  if (!url) return false;
  return AUTH_URLS.some((u) => url.includes(u));
}

function newRequestId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Cada requisição é rastreada no backend (X-Request-ID → logs estruturados)
api.interceptors.request.use((config) => {
  config.headers['X-Request-ID'] = newRequestId();
  return config;
});

// ---------------------------------------------------------------------------
// Servidor a arrancar (plano gratuito do Render adormece sem uso).
// Enquanto o Render acorda o backend responde 502/503/504 com uma página HTML,
// ou a ligação falha. Nesses casos o pedido não chegou à aplicação, por isso
// repete-se (até ~2,5 min) e avisa-se o ecrã com o evento "server:warming".
// Um 503 em JSON é uma resposta da própria aplicação e não se repete.
export const WARMUP_RETRY_DELAY_MS = 5000;
export const WARMUP_MAX_ATTEMPTS = 30;
export const WARMUP_FIRST_RETRY_MS = 1500;

export function isWarmingUp(err) {
  if (!err || !err.config) return false;
  // Pedido cancelado pela própria página (mudou de ecrã): não é o servidor a dormir.
  if (err.code === 'ERR_CANCELED' || err.name === 'CanceledError' || (err.config.signal && err.config.signal.aborted)) return false;
  const method = String(err.config.method || 'get').toLowerCase();
  if (!err.response) {
    // Sem internet no aparelho: não é o servidor a dormir.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    // Sem resposta: só se repete o que não altera dados.
    // O login também pode repetir-se: entrar duas vezes não estraga nada.
    const url = String(err.config.url || '');
    return (['get', 'head'].includes(method) || url.includes('/auth/login')) && !err.config.__semRepeticao;
  }
  const { status, headers = {} } = err.response;
  if (![502, 503, 504].includes(status)) return false;
  const type = String(headers['content-type'] || headers['Content-Type'] || '');
  return !type.includes('application/json');
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let warmingSince = null;

function emit(name, detail) {
  try { window.dispatchEvent(new CustomEvent(name, { detail })); } catch (_) { /* sem janela */ }
}

api.interceptors.response.use(
  (res) => {
    if (warmingSince) {
      warmingSince = null;
      emit('server:ready');
    }
    return res;
  },
  async (err) => {
    if (isWarmingUp(err) && typeof api.request === 'function') {
      const config = err.config;
      config.__tentativa = (config.__tentativa || 0) + 1;
      if (config.__tentativa <= WARMUP_MAX_ATTEMPTS) {
        // Uma falha isolada (rede a oscilar, portátil a acordar) repete-se em
        // silêncio; o aviso só aparece se a segunda tentativa também falhar.
        if (config.__tentativa >= 2) {
          if (!warmingSince) warmingSince = Date.now();
          emit('server:warming', { since: warmingSince, attempt: config.__tentativa });
        }
        await wait(config.__tentativa === 1 ? WARMUP_FIRST_RETRY_MS : WARMUP_RETRY_DELAY_MS);
        return api.request(config);
      }
      warmingSince = null;
      emit('server:ready');
    } else if (warmingSince) {
      // O servidor respondeu (mesmo com erro, ex.: 401 ou 404): já está acordado.
      warmingSince = null;
      emit('server:ready');
    }
    const status = err.response ? err.response.status : null;
    const url = err.config ? err.config.url : '';

    // Apenas um 401 REAL de endpoint protegido significa sessão inválida.
    // Erros de rede, 4xx/5xx e erros de autenticação (credenciais erradas,
    // /auth/perfil sem sessão) NUNCA devem destruir a sessão indevidamente.
    if (status === 401 && !isAuthUrl(url)) {
      window.dispatchEvent(new CustomEvent('auth:session-expired'));
    }

    return Promise.reject(err);
  }
);

export default api;

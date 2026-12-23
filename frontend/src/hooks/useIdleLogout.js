import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Fim de sessão por inactividade.
 *
 * - Conta como actividade: rato, teclado, toque, roda/scroll.
 * - A última actividade fica guardada no navegador e é partilhada entre
 *   separadores: mexer num separador mantém os outros abertos.
 * - Ao reabrir o site depois do tempo limite, a sessão termina logo.
 * - Um minuto antes, aparece um aviso com «Continuar».
 */

export const IDLE_STORAGE_KEY = 'colegio:ultima-actividade';
export const IDLE_MINUTES = Number(process.env.REACT_APP_IDLE_MINUTES) || 30;
export const WARNING_SECONDS = 60;
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel', 'scroll'];
const WRITE_THROTTLE_MS = 5000;

export function readLastActivity() {
  try {
    const v = Number(window.localStorage.getItem(IDLE_STORAGE_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch (_) {
    return null;
  }
}

export function markActivity(now = Date.now()) {
  try { window.localStorage.setItem(IDLE_STORAGE_KEY, String(now)); } catch (_) { /* sem armazenamento */ }
}

export function clearActivity() {
  try { window.localStorage.removeItem(IDLE_STORAGE_KEY); } catch (_) { /* nada */ }
}

export default function useIdleLogout({ active, onTimeout, minutes = IDLE_MINUTES, warningSeconds = WARNING_SECONDS }) {
  const limitMs = minutes * 60 * 1000;
  const warnMs = Math.min(warningSeconds * 1000, limitMs);
  const [secondsLeft, setSecondsLeft] = useState(null); // null = sem aviso
  const lastWriteRef = useRef(0);
  const memoryRef = useRef(Date.now()); // se o armazenamento falhar
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;

  const lastActivity = () => readLastActivity() ?? memoryRef.current;

  const register = useCallback((force = false) => {
    const now = Date.now();
    memoryRef.current = now;
    if (force || now - lastWriteRef.current > WRITE_THROTTLE_MS) {
      lastWriteRef.current = now;
      markActivity(now);
    }
  }, []);

  const keepAlive = useCallback(() => {
    register(true);
    setSecondsLeft(null);
  }, [register]);

  useEffect(() => {
    if (!active) { setSecondsLeft(null); return undefined; }

    // Reabriu o site depois do limite: termina já.
    const stored = readLastActivity();
    if (stored && Date.now() - stored >= limitMs) {
      onTimeoutRef.current?.();
      return undefined;
    }
    if (!stored) register(true);

    let warning = false;
    const onActivity = () => { if (!warning) register(); };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));

    const tick = setInterval(() => {
      const idle = Date.now() - lastActivity();
      if (idle >= limitMs) {
        clearInterval(tick);
        setSecondsLeft(null);
        onTimeoutRef.current?.();
        return;
      }
      if (idle >= limitMs - warnMs) {
        warning = true;
        setSecondsLeft(Math.ceil((limitMs - idle) / 1000));
      } else if (warning) {
        // Outro separador teve actividade.
        warning = false;
        setSecondsLeft(null);
      }
    }, 1000);

    return () => {
      clearInterval(tick);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, limitMs, warnMs, register]);

  return { secondsLeft, keepAlive };
}

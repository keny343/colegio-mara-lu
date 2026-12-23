import React, { useEffect, useState } from 'react';

/**
 * Aviso fixo enquanto o servidor arranca (o Render gratuito adormece sem uso).
 * Os pedidos são repetidos automaticamente; não é preciso recarregar a página.
 */
export default function ServerWarmingBanner() {
  const [since, setSince] = useState(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    const onWarming = (e) => setSince((prev) => prev || (e.detail && e.detail.since) || Date.now());
    const onReady = () => setSince(null);
    window.addEventListener('server:warming', onWarming);
    window.addEventListener('server:ready', onReady);
    return () => {
      window.removeEventListener('server:warming', onWarming);
      window.removeEventListener('server:ready', onReady);
    };
  }, []);

  useEffect(() => {
    if (!since) return undefined;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [since]);

  if (!since) return null;
  const seconds = Math.max(0, Math.round((Date.now() - since) / 1000));
  return (
    <div className="server-warming" role="status" aria-live="polite">
      <span className="server-warming__spinner" aria-hidden="true" />
      O servidor está a iniciar — aguarde, pode levar até 1–2 minutos ({seconds} s). Não é preciso recarregar.
    </div>
  );
}

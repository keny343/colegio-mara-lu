import React, { useEffect, useState } from 'react';
import { CheckCircle, XCircle, Info, X } from 'lucide-react';

/**
 * Toast global de feedback.
 * Uso: <Toast message="Nota lançada!" type="success" onClose={() => setToast(null)} />
 * type: 'success' | 'error' | 'info'
 */
export default function Toast({ message, type = 'success', onClose, duration = 3500 }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!message) return;
    setVisible(true);
    const t = setTimeout(() => {
      setVisible(false);
      setTimeout(onClose, 300);
    }, duration);
    return () => clearTimeout(t);
  }, [message, duration, onClose]);

  if (!message) return null;

  const colors = {
    success: { bg: 'var(--color-success-fg)', border: 'var(--color-success)', icon: <CheckCircle size={20} color="currentColor" /> },
    error:   { bg: 'var(--color-danger-fg)', border: 'var(--color-danger)', icon: <XCircle size={20} color="currentColor" /> },
    info:    { bg: 'var(--color-info-fg)', border: 'var(--color-info-border)', icon: <Info size={20} color="currentColor" /> },
  };
  const c = colors[type] || colors.info;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      style={{
      position: 'fixed', bottom: 28, right: 28, zIndex: 9999,
      display: 'flex', alignItems: 'center', gap: 12,
      background: c.bg, color: 'var(--color-on-dark)', border: `1.5px solid ${c.border}`,
      borderRadius: 'var(--radius-modal)', padding: '14px 20px',
      boxShadow: 'var(--sombra-lg)',
      minWidth: 260, maxWidth: 420,
      transform: visible ? 'translateY(0) scale(1)' : 'translateY(30px) scale(0.95)',
      opacity: visible ? 1 : 0,
      transition: 'all 0.28s cubic-bezier(.4,0,.2,1)',
      pointerEvents: 'auto',
    }}>
      {c.icon}
      <span style={{ color: 'var(--color-on-dark)', fontWeight: 600, fontSize: 'var(--text-sm)', flex: 1 }}>{message}</span>
      <button
        type="button"
        aria-label="Fechar notificação"
        onClick={() => { setVisible(false); setTimeout(onClose, 300); }}
        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'rgba(255,255,255,0.75)', display: 'flex', alignItems: 'center' }}
      >
        <X size={16} />
      </button>
    </div>
  );
}

/** Hook helper para usar Toast facilmente */
export function useToast() {
  const [toast, setToast] = useState(null);
  const showToast = (message, type = 'success') => setToast({ message, type, key: Date.now() });
  const clearToast = () => setToast(null);
  return { toast, showToast, clearToast };
}
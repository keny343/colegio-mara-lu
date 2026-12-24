import React from 'react';

/**
 * Cartão de número. tone: laranja | castanho | castanho-medio | verde | vermelho | amarelo | azul.
 * variant: emphasis (prioritário) | quiet (contexto).
 */
export function StatCard({ icon, value, label, hint, tone, variant, className = '' }) {
  const cls = [
    'stat-card',
    variant && `stat-card--${variant}`,
    tone && `stat-card--${tone}`,
    className,
  ].filter(Boolean).join(' ');
  return (
    <div className={cls}>
      {icon && <div className="stat-icon" aria-hidden="true">{icon}</div>}
      <div className="stat-number">{value}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

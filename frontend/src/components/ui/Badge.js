import React from 'react';

// Tons semânticos (preferir estes) + nomes antigos mantidos por compatibilidade.
const TONES = {
  success: 'badge-aprovada',
  warning: 'badge-pendente',
  danger: 'badge-rejeitada',
  info: 'badge-em_analise',
  neutral: 'badge-cancelada',
  brand: 'badge-brand',
  green: 'badge-aprovada',
  red: 'badge-rejeitada',
  yellow: 'badge-pendente',
  blue: 'badge-em_analise',
  gray: 'badge-cancelada',
};

export function Badge({ tone = 'neutral', dot = false, children, className = '' }) {
  return (
    <span className={`badge ${TONES[tone] || TONES.neutral}${dot ? ' badge--dot' : ''}${className ? ` ${className}` : ''}`}>
      {children}
    </span>
  );
}

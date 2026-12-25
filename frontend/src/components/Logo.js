import React from 'react';
import marca from '../assets/marca-mara-lu.png';
import logoCompleto from '../assets/logo-mara-lu.png';

/**
 * Logótipo do Colégio Mara & Lu.
 * - Marca: só o disco laranja com a aluna (lê-se bem até 24 px) — barras e menus.
 * - Completo: com «MARA E LÚ» e «Ensino Primário Iº & IIº Ciclo» — a partir de ~72 px.
 * Decorativo por omissão (o nome da escola aparece sempre em texto ao lado).
 */
export function LogoMarca({ size = 36, className = '', alt = '' }) {
  return <img src={marca} width={size} height={size} alt={alt} className={`logo-marca${className ? ` ${className}` : ''}`} />;
}

export function LogoCompleto({ size = 96, className = '', alt = 'Colégio Mara & Lu' }) {
  return <img src={logoCompleto} width={size} height={size} alt={alt} className={`logo-completo${className ? ` ${className}` : ''}`} />;
}

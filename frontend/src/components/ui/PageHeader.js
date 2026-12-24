import React from 'react';

/**
 * Cabeçalho único de página: título (h1), subtítulo, âmbito e acções.
 * Substitui page-header / dash-header / acad-header / ap-header.
 */
export function PageHeader({
  title,
  subtitle,
  eyebrow,
  icon,
  meta,
  actions,
  children,
  className = '',
}) {
  return (
    <header className={`page-header${actions ? ' page-header--with-actions' : ''}${className ? ` ${className}` : ''}`}>
      <div className="page-header-main">
        {eyebrow && <p className="page-header-eyebrow">{eyebrow}</p>}
        <h1 className="page-header-title">
          {icon && <span className="page-header-icon" aria-hidden="true">{icon}</span>}
          {title}
        </h1>
        {subtitle && <p className="page-header-sub">{subtitle}</p>}
        {meta && <p className="page-header-ambito">{meta}</p>}
        {children}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  );
}

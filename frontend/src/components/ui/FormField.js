import React from 'react';

export function FormField({ label, htmlFor, required, error, hint, children, className = '' }) {
  // Um rótulo que já traz «*» não leva o segundo asterisco de «required».
  const textoLabel = required && typeof label === 'string' ? label.replace(/\s*\*\s*$/, '') : label;
  return (
    <div className={`form-group${className ? ` ${className}` : ''}`}>
      {label && (
        <label className="form-label" htmlFor={htmlFor}>
          {textoLabel}
          {required && <span className="form-required" aria-hidden="true"> *</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="form-error" role="alert">{error}</p>
      ) : hint ? (
        <p className="form-hint">{hint}</p>
      ) : null}
    </div>
  );
}

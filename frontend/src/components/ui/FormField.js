import React, { useId } from 'react';

const CONTROLOS = ['input', 'select', 'textarea'];

// Liga o rótulo ao controlo mesmo quando a página não passa `htmlFor`:
// se o filho único for um campo (Input/Select/Textarea ou elemento nativo) sem id,
// recebe um id gerado. Também liga a mensagem de erro/ajuda via aria-describedby.
function ehControlo(el) {
  if (!React.isValidElement(el)) return false;
  if (typeof el.type === 'string') return CONTROLOS.includes(el.type);
  const nome = el.type?.displayName || el.type?.render?.name || el.type?.name || '';
  return ['Input', 'Select', 'Textarea'].includes(nome);
}

export function FormField({ label, htmlFor, required, error, hint, children, className = '' }) {
  const autoId = useId();
  const unico = React.Children.count(children) === 1 ? React.Children.only(children) : null;
  const controlo = unico && ehControlo(unico) ? unico : null;
  const id = htmlFor || controlo?.props.id || (controlo ? `campo-${autoId.replace(/:/g, '')}` : undefined);
  const descId = (error || hint) && id ? `${id}-desc` : undefined;

  let conteudo = children;
  if (controlo) {
    const extra = {};
    if (!controlo.props.id) extra.id = id;
    if (descId && !controlo.props['aria-describedby']) extra['aria-describedby'] = descId;
    if (error && controlo.props['aria-invalid'] == null) extra['aria-invalid'] = true;
    if (required && controlo.props.required == null && controlo.props['aria-required'] == null) extra['aria-required'] = true;
    if (Object.keys(extra).length) conteudo = React.cloneElement(controlo, extra);
  }

  // Um rótulo que já traz «*» não leva o segundo asterisco de «required».
  const textoLabel = required && typeof label === 'string' ? label.replace(/\s*\*\s*$/, '') : label;
  return (
    <div className={`form-group${className ? ` ${className}` : ''}`}>
      {label && (
        <label className="form-label" htmlFor={id}>
          {textoLabel}
          {required && <span className="form-required" aria-hidden="true"> *</span>}
        </label>
      )}
      {conteudo}
      {error ? (
        <p className="form-error" role="alert" id={descId}>{error}</p>
      ) : hint ? (
        <p className="form-hint" id={descId}>{hint}</p>
      ) : null}
    </div>
  );
}

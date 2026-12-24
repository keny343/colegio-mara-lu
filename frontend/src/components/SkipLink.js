import React from 'react';

// Leva o foco do teclado para o conteúdo principal, saltando a navegação
// (sidebar no painel, barra superior no portal).
export default function SkipLink() {
  const saltar = (e) => {
    const alvo = document.querySelector('main') || document.getElementById('conteudo');
    if (!alvo) return;
    e.preventDefault();
    if (!alvo.hasAttribute('tabindex')) alvo.setAttribute('tabindex', '-1');
    alvo.focus();
    alvo.scrollIntoView?.({ block: 'start' });
  };
  return <a href="#conteudo" className="skip-link" onClick={saltar}>Saltar para o conteúdo</a>;
}

import React from 'react';
import { render, screen } from '@testing-library/react';
import MarkdownText, { parseBlocks } from './MarkdownText';

test('separa títulos, listas e parágrafos', () => {
  const blocks = parseBlocks('### Passo 1\n- **Sessão**: faça login\n- Cache\n\n1. Um\n2. Dois\nTexto final');
  expect(blocks.map((b) => b.type)).toEqual(['h', 'ul', 'ol', 'p']);
  expect(blocks[1].items).toEqual(['**Sessão**: faça login', 'Cache']);
});

test('mostra negrito e código sem os símbolos de Markdown', () => {
  render(<MarkdownText text={'Abra **/admin/notas** e veja `Failed to fetch`.'} />);
  expect(screen.getByText('/admin/notas').tagName).toBe('STRONG');
  expect(screen.getByText('Failed to fetch').tagName).toBe('CODE');
});

test('nunca interpreta HTML vindo do modelo', () => {
  const { container } = render(<MarkdownText text={'<img src=x onerror="alert(1)"> olá'} />);
  expect(container.querySelector('img')).toBeNull();
  expect(container.textContent).toContain('<img src=x');
});

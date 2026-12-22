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

test('mostra tabelas, incluindo as que o modelo junta numa só linha', () => {
  const inline = '| Disciplina | Média | |------------|------------| | Física | 11,0 | | Matemática | 14,5 |';
  const blocks = parseBlocks(`Notas:\n${inline}\nFim.`);
  expect(blocks.map((b) => b.type)).toEqual(['p', 'table', 'p']);
  expect(blocks[1].header).toEqual(['Disciplina', 'Média']);
  expect(blocks[1].rows).toEqual([['Física', '11,0'], ['Matemática', '14,5']]);
  const { container } = render(<MarkdownText text={inline} />);
  expect(container.querySelectorAll('td')).toHaveLength(4);
});

test('linhas normais com uma barra não viram tabela', () => {
  expect(parseBlocks('Opção A | Opção B').map((b) => b.type)).toEqual(['p']);
});

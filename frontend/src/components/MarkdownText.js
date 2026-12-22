import React from 'react';
import './MarkdownText.css';

/**
 * Markdown simples e seguro para as respostas dos assistentes.
 *
 * Suporta títulos (#, ##, ###), listas (-, *, 1.), tabelas, negrito (**), itálico
 * (_ ou *), código (`) e parágrafos. Não usa dangerouslySetInnerHTML: todo o
 * texto passa como texto React, por isso HTML vindo do modelo nunca é
 * interpretado.
 */

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|_[^_\s][^_]*_|\*[^*\s][^*]*\*)/g;

function renderInline(text, keyPrefix) {
  const parts = String(text).split(INLINE).filter((part) => part !== '');
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(part)) return <code key={key}>{part.slice(1, -1)}</code>;
    if (/^_[^_]+_$/.test(part) || /^\*[^*]+\*$/.test(part)) return <em key={key}>{part.slice(1, -1)}</em>;
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

const TABLE_ROW = /^\|.*\|$/;
const TABLE_DIVIDER = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/;

function splitRow(line) {
  return line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

export function parseBlocks(source) {
  // O modelo por vezes junta uma tabela numa só linha ("| a | b | |---|---| | 1 | 2 |"):
  // separa-a em linhas antes de analisar.
  const normalized = String(source || '')
    .replace(/\r\n/g, '\n')
    .replace(/\|\s+\|(?=\s*[-:]{2,}|\s*[^|\n]+\s*\|)/g, (match, offset, text) =>
      /\|[^\n]*\|/.test(text.slice(0, offset + 1)) ? '|\n|' : match);
  const lines = normalized.split('\n');
  const blocks = [];
  let paragraph = [];
  let list = null;
  let table = null;

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: 'p', text: paragraph.join(' ') });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  const flushTable = () => {
    if (table && table.rows.length) blocks.push(table);
    else if (table) paragraph.push(table.header.join(' '));
    table = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (TABLE_ROW.test(line)) {
      flushParagraph();
      flushList();
      if (!table) {
        table = { type: 'table', header: splitRow(line), rows: [] };
      } else if (!TABLE_DIVIDER.test(line)) {
        table.rows.push(splitRow(line));
      }
      continue;
    }
    flushTable();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'h', level: Math.min(heading[1].length + 2, 6), text: heading[2] });
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      flushParagraph();
      const type = bullet ? 'ul' : 'ol';
      if (!list || list.type !== type) {
        flushList();
        list = { type, items: [] };
      }
      list.items.push((bullet || numbered)[1]);
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushTable();
  flushParagraph();
  flushList();
  return blocks;
}

export default function MarkdownText({ text, className = '' }) {
  const blocks = parseBlocks(text);
  return (
    <div className={`md-text ${className}`.trim()}>
      {blocks.map((block, index) => {
        const key = `b${index}`;
        if (block.type === 'h') {
          return React.createElement(`h${block.level}`, { key }, renderInline(block.text, key));
        }
        if (block.type === 'ul' || block.type === 'ol') {
          const Tag = block.type;
          return (
            <Tag key={key}>
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>
              ))}
            </Tag>
          );
        }
        if (block.type === 'table') {
          return (
            <div className="md-table-wrap" key={key}>
              <table>
                <thead>
                  <tr>{block.header.map((cell, i) => <th key={`${key}-h${i}`}>{renderInline(cell, `${key}-h${i}`)}</th>)}</tr>
                </thead>
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={`${key}-r${r}`}>
                      {row.map((cell, c) => <td key={`${key}-r${r}-${c}`}>{renderInline(cell, `${key}-r${r}-${c}`)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return <p key={key}>{renderInline(block.text, key)}</p>;
      })}
    </div>
  );
}

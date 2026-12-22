/**
 * Exportação de respostas do Assistente BI para Excel e PDF.
 *
 * O relatório é construído a partir da mensagem guardada na base de dados
 * (cartões, tabela, gráfico e leituras calculados no servidor no momento da
 * resposta). O browser só indica qual mensagem quer exportar; nunca envia
 * números. O texto da IA entra apenas na secção "Interpretação (IA)".
 */
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

const SCHOOL_NAME = 'Colégio Mara e Lu';
const BRAND = '#3e8964';
const ACCENT = '#b96636';
const MAX_PDF_TABLE_ROWS = 40;
const MAX_CHART_ITEMS = 12;

// ---------------------------------------------------------------------------
// Texto
// ---------------------------------------------------------------------------

// As fontes base do PDF só têm o alfabeto latino (WinAnsi): troca os
// caracteres tipográficos que os modelos usam por equivalentes simples.
function pdfSafe(value) {
  return String(value ?? '')
    .replace(/[\u2010\u2011\u2012\u2212]/g, '-')
    .replace(/[\u00a0\u2007\u2009\u202f]/g, ' ')
    .replace(/[\u2264]/g, '<=')
    .replace(/[\u2265]/g, '>=')
    .replace(/[^\x09\x0a\x0d\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g, '');
}

// Converte o Markdown simples da resposta em linhas de texto para o PDF/Excel.
function markdownToLines(markdown) {
  const lines = [];
  for (const raw of String(markdown || '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      continue;
    }
    if (/^\|?\s*:?-{2,}/.test(line)) continue; // separador de tabela
    if (line.startsWith('|')) {
      line = line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()).filter(Boolean).join(' — ');
    }
    line = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*]\s+/, '• ')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/(^|\s)\*(.+?)\*(?=\s|$)/g, '$1$2')
      .replace(/_(.+?)_/g, '$1')
      .replace(/`([^`]+)`/g, '$1');
    lines.push(line);
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// Números à portuguesa (81,6 em vez de 81.6) no PDF; o Excel guarda números.
function formatValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value.toLocaleString('pt-PT', { maximumFractionDigits: 2 });
  }
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) {
    return Number(value).toLocaleString('pt-PT', { maximumFractionDigits: 2 });
  }
  return value ?? '';
}

function formatDate(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return String(value || '');
  return date.toLocaleString('pt-PT', { timeZone: 'Africa/Luanda' });
}

function safeFileName(text) {
  const base = String(text || 'relatorio-bi')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60);
  return base || 'relatorio-bi';
}

// ---------------------------------------------------------------------------
// Relatório (estrutura comum)
// ---------------------------------------------------------------------------

/**
 * @param {object} message mensagem guardada ({ content, meta, createdAt })
 * @param {object} user utilizador autenticado (só o nome é usado)
 */
function buildReport(message, user) {
  const visuals = message && message.meta && message.meta.visuals;
  if (!visuals || !visuals.metric) {
    const error = new Error('Esta resposta não tem indicadores para exportar.');
    error.status = 422;
    throw error;
  }
  const table = visuals.table && Array.isArray(visuals.table.rows) ? visuals.table : null;
  const columns = table
    ? (table.columns && table.columns.length
      ? table.columns
      : Object.keys(table.rows[0] || {}).map((key) => ({ key, label: key })))
    : [];

  return {
    title: visuals.metric.name,
    metric: visuals.metric,
    generatedAt: visuals.generatedAt || message.createdAt,
    exportedAt: new Date().toISOString(),
    exportedBy: (user && (user.nome || user.name || user.email)) || 'Administrador',
    cards: Array.isArray(visuals.cards) ? visuals.cards : [],
    insights: Array.isArray(visuals.insights) ? visuals.insights : [],
    chart: visuals.chart && Array.isArray(visuals.chart.data) && visuals.chart.data.length ? visuals.chart : null,
    table: table ? { columns, rows: table.rows } : null,
    interpretation: markdownToLines(message.content),
    fileName: `${safeFileName(visuals.metric.name)}-${new Date().toISOString().slice(0, 10)}`,
  };
}

// ---------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------

function styleHeader(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3E8964' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
}

function cellValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return value;
  const text = String(value);
  return /^-?\d+(?:\.\d+)?$/.test(text) ? Number(text) : text;
}

async function buildXlsx(report) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = SCHOOL_NAME;
  workbook.created = new Date(report.exportedAt);

  const resumo = workbook.addWorksheet('Resumo');
  resumo.columns = [{ width: 38 }, { width: 60 }];
  resumo.addRow([`${SCHOOL_NAME} — Relatório de BI`]).font = { bold: true, size: 14 };
  resumo.addRow([]);
  [
    ['Indicador', report.metric.name],
    ['Descrição', report.metric.description || ''],
    ['Período', report.metric.period || ''],
    ['Dados calculados em', formatDate(report.generatedAt)],
    ['Exportado em', formatDate(report.exportedAt)],
    ['Exportado por', report.exportedBy],
  ].forEach((values) => {
    const row = resumo.addRow(values);
    row.getCell(1).font = { bold: true };
    row.getCell(2).alignment = { wrapText: true };
  });
  if (report.cards.length) {
    resumo.addRow([]);
    styleHeader(resumo.addRow(['Valor', 'Resultado']));
    report.cards.forEach((card) => resumo.addRow([card.label, cellValue(card.value)]));
  }

  if (report.table) {
    const sheet = workbook.addWorksheet('Tabela');
    sheet.columns = report.table.columns.map((c) => ({ header: c.label, key: c.key, width: Math.max(12, String(c.label).length + 4) }));
    styleHeader(sheet.getRow(1));
    report.table.rows.forEach((row) => {
      const values = {};
      report.table.columns.forEach((c) => { values[c.key] = cellValue(row[c.key]); });
      sheet.addRow(values);
    });
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
  }

  if (report.chart) {
    const sheet = workbook.addWorksheet('Gráfico (dados)');
    const nameKey = report.chart.nameKey || 'etiqueta';
    const dataKey = report.chart.dataKey || 'valor';
    sheet.columns = [{ header: report.chart.title || 'Categoria', key: 'n', width: 40 }, { header: 'Valor', key: 'v', width: 14 }];
    styleHeader(sheet.getRow(1));
    report.chart.data.forEach((item) => sheet.addRow({ n: item[nameKey], v: cellValue(item[dataKey]) }));
  }

  if (report.insights.length) {
    const sheet = workbook.addWorksheet('Leituras');
    sheet.columns = [{ header: 'Leitura', key: 't', width: 36 }, { header: 'Detalhe', key: 'd', width: 90 }];
    styleHeader(sheet.getRow(1));
    report.insights.forEach((i) => {
      sheet.addRow({ t: i.title, d: i.detail }).getCell(2).alignment = { wrapText: true };
    });
  }

  const ia = workbook.addWorksheet('Interpretação (IA)');
  ia.columns = [{ width: 110 }];
  ia.addRow(['Texto produzido pelo assistente de IA a partir dos valores acima. Os números oficiais são os das outras folhas.']).font = { italic: true };
  ia.addRow([]);
  report.interpretation.forEach((line) => {
    ia.addRow([line]).getCell(1).alignment = { wrapText: true };
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

function drawBarChart(doc, chart) {
  const nameKey = chart.nameKey || 'etiqueta';
  const dataKey = chart.dataKey || 'valor';
  const items = chart.data
    .map((item) => ({ label: pdfSafe(item[nameKey]), value: Number(item[dataKey]) || 0 }))
    .slice(0, MAX_CHART_ITEMS);
  const max = Math.max(...items.map((i) => i.value), 0) || 1;
  const left = doc.page.margins.left;
  const labelWidth = 150;
  const barMax = doc.page.width - doc.page.margins.right - left - labelWidth - 50;
  const barHeight = 14;

  doc.font('Helvetica-Bold').fontSize(11).fillColor('#222').text(pdfSafe(chart.title || 'Gráfico'));
  doc.moveDown(0.4);
  for (const item of items) {
    if (doc.y + barHeight + 6 > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const y = doc.y;
    doc.font('Helvetica').fontSize(9).fillColor('#333')
      .text(item.label, left, y + 2, { width: labelWidth - 8, ellipsis: true, lineBreak: false });
    const width = Math.max(2, (item.value / max) * barMax);
    doc.rect(left + labelWidth, y, width, barHeight).fill(ACCENT);
    doc.fillColor('#222').text(item.value.toLocaleString('pt-PT'), left + labelWidth + width + 6, y + 2, { lineBreak: false });
    doc.x = left;
    doc.y = y + barHeight + 6;
  }
  if (chart.data.length > MAX_CHART_ITEMS) {
    doc.fontSize(8).fillColor('#666').text(`Mostrados ${MAX_CHART_ITEMS} de ${chart.data.length}. A lista completa está no ficheiro Excel.`);
  }
  doc.fillColor('#222');
}

function drawTable(doc, table) {
  const left = doc.page.margins.left;
  const totalWidth = doc.page.width - left - doc.page.margins.right;
  const columns = table.columns.slice(0, 7);
  const colWidth = totalWidth / columns.length;
  const rows = table.rows.slice(0, MAX_PDF_TABLE_ROWS);

  const drawRow = (values, header) => {
    doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    const height = Math.max(...values.map((v) => doc.heightOfString(pdfSafe(v), { width: colWidth - 6 }))) + 6;
    if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const y = doc.y;
    if (header) doc.rect(left, y, totalWidth, height).fill(BRAND);
    values.forEach((value, index) => {
      doc.fillColor(header ? '#fff' : '#222')
        .text(pdfSafe(value), left + index * colWidth + 3, y + 3, { width: colWidth - 6 });
    });
    doc.moveTo(left, y + height).lineTo(left + totalWidth, y + height).strokeColor('#ddd').stroke();
    doc.x = left;
    doc.y = y + height;
  };

  drawRow(columns.map((c) => c.label), true);
  rows.forEach((row) => drawRow(columns.map((c) => formatValue(row[c.key])), false));
  doc.fillColor('#666').fontSize(8).moveDown(0.3);
  if (table.rows.length > rows.length || table.columns.length > columns.length) {
    doc.text('Tabela resumida. A versão completa está no ficheiro Excel.');
  }
  doc.fillColor('#222');
}

function section(doc, title) {
  if (doc.y > doc.page.height - doc.page.margins.bottom - 60) doc.addPage();
  doc.moveDown(0.8);
  doc.font('Helvetica-Bold').fontSize(12).fillColor(BRAND).text(pdfSafe(title));
  doc.moveDown(0.3);
  doc.fillColor('#222').font('Helvetica').fontSize(10);
}

function buildPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: pdfSafe(report.title), Author: SCHOOL_NAME } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Cabeçalho
    doc.rect(0, 0, doc.page.width, 70).fill(BRAND);
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(18).text(pdfSafe(SCHOOL_NAME), 48, 20);
    doc.font('Helvetica').fontSize(10).text('Relatório do Assistente de BI', 48, 44);
    doc.fillColor('#222');
    doc.x = 48;
    doc.y = 90;

    doc.font('Helvetica-Bold').fontSize(15).text(pdfSafe(report.metric.name));
    doc.font('Helvetica').fontSize(9).fillColor('#555')
      .text(pdfSafe(`Período: ${report.metric.period || '—'}  ·  Dados de ${formatDate(report.generatedAt)}  ·  Exportado por ${report.exportedBy} em ${formatDate(report.exportedAt)}`));
    if (report.metric.description) {
      doc.moveDown(0.3).fillColor('#333').fontSize(10).text(pdfSafe(report.metric.description));
    }

    if (report.cards.length) {
      section(doc, 'Indicadores');
      report.cards.forEach((card) => {
        doc.font('Helvetica').text(pdfSafe(`${card.label}: `), { continued: true })
          .font('Helvetica-Bold').text(pdfSafe(formatValue(card.value)));
      });
    }

    if (report.chart) {
      section(doc, 'Gráfico');
      drawBarChart(doc, report.chart);
    }

    if (report.table) {
      section(doc, 'Tabela');
      drawTable(doc, report.table);
    }

    if (report.insights.length) {
      section(doc, 'Leituras automáticas');
      report.insights.forEach((i) => {
        doc.font('Helvetica-Bold').text(pdfSafe(`${i.title}: `), { continued: true })
          .font('Helvetica').text(pdfSafe(i.detail));
        doc.moveDown(0.2);
      });
    }

    if (report.interpretation.length) {
      section(doc, 'Interpretação (IA)');
      doc.font('Helvetica-Oblique').fontSize(8).fillColor('#777')
        .text('Texto produzido pelo assistente de IA a partir dos valores acima. Os números oficiais são os das secções anteriores.');
      doc.moveDown(0.4).font('Helvetica').fontSize(10).fillColor('#222');
      report.interpretation.forEach((line) => {
        if (line === '') doc.moveDown(0.4);
        else doc.text(pdfSafe(line));
      });
    }

    doc.end();
  });
}

const FORMATS = Object.freeze({
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', build: buildXlsx },
  pdf: { mime: 'application/pdf', build: buildPdf },
});

module.exports = {
  FORMATS,
  pdfSafe,
  formatValue,
  markdownToLines,
  buildReport,
  buildXlsx,
  buildPdf,
};

const ExcelJS = require('exceljs');
const aiExport = require('../../../src/modules/ai/ai.export');
const aiConversations = require('../../../src/modules/ai/ai.conversations');
const { exportBiMessage } = require('../../../src/modules/ai/ai.controller');

const message = {
  id: '11111111-2222-3333-4444-555555555555',
  createdAt: '2026-12-22T20:00:00.000Z',
  content: '**Resultado:** 100 %\n\n| Turma | Taxa |\n|---|---|\n| 10A | 100 |\n\n- Com apenas 2 alunos, não é representativo.',
  meta: {
    visuals: {
      generatedAt: '2026-12-22T20:00:00.000Z',
      metric: { id: 'resumo_executivo', name: 'Resumo executivo', description: 'd', period: 'actual' },
      cards: [{ label: 'Alunos registados', value: 2 }],
      insights: [{ title: 'Poucos dados', detail: 'Com apenas 2 alunos registados…' }],
      chart: { type: 'bar', title: 'T', dataKey: 'valor', nameKey: 'etiqueta', data: [{ etiqueta: '10.ª A', valor: 3 }] },
      table: { columns: [{ key: 'turma', label: 'Turma' }, { key: 'taxa', label: 'Taxa' }], rows: [{ turma: '10A', taxa: '100.0' }] },
    },
  },
};

function fakeRes() {
  const res = { headers: {}, statusCode: 200 };
  res.status = (code) => { res.statusCode = code; return res; };
  res.setHeader = (key, value) => { res.headers[key] = value; return res; };
  res.send = (body) => { res.body = body; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
}

describe('Exportação do Assistente BI', () => {
  afterEach(() => jest.restoreAllMocks());

  test('converte o Markdown da resposta em linhas simples', () => {
    expect(aiExport.markdownToLines(message.content)).toEqual([
      'Resultado: 100 %',
      '',
      'Turma — Taxa',
      '10A — 100',
      '',
      '• Com apenas 2 alunos, não é representativo.',
    ]);
  });

  test('limpa caracteres que as fontes do PDF não têm', () => {
    expect(aiExport.pdfSafe('aluno‑disciplina ≥ 10\u202f%')).toBe('aluno-disciplina >= 10 %');
    expect(aiExport.pdfSafe('Direcção — 10.ª classe')).toBe('Direcção — 10.ª classe');
  });

  test('uma resposta sem indicadores não é exportável', () => {
    expect(() => aiExport.buildReport({ content: 'x', meta: null }, {})).toThrow(/não tem indicadores/);
  });

  test('o Excel tem as folhas esperadas, com números como números', async () => {
    const report = aiExport.buildReport(message, { nome: 'Admin' });
    const buffer = await aiExport.buildXlsx(report);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    expect(workbook.worksheets.map((w) => w.name)).toEqual(['Resumo', 'Tabela', 'Gráfico (dados)', 'Leituras', 'Interpretação (IA)']);
    expect(workbook.getWorksheet('Tabela').getRow(2).getCell(2).value).toBe(100);
  });

  test('o PDF é gerado', async () => {
    const buffer = await aiExport.buildPdf(aiExport.buildReport(message, { nome: 'Admin' }));
    expect(buffer.slice(0, 5).toString()).toBe('%PDF-');
  });

  test('o controlador só exporta mensagens do próprio utilizador e com formato válido', async () => {
    const owned = jest.spyOn(aiConversations, 'getOwnedAssistantMessage').mockResolvedValue(message);
    const req = { user: { id: 1, nome: 'Admin' }, params: { messageId: message.id }, query: { format: 'pdf' } };
    const res = fakeRes();
    await exportBiMessage(req, res);
    expect(owned).toHaveBeenCalledWith(1, 'bi', message.id);
    expect(res.headers['Content-Type']).toBe('application/pdf');
    expect(res.headers['Content-Disposition']).toMatch(/attachment; filename="resumo-executivo-\d{4}-\d{2}-\d{2}\.pdf"/);

    const bad = fakeRes();
    await exportBiMessage({ ...req, query: { format: 'exe' } }, bad);
    expect(bad.statusCode).toBe(400);

    owned.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 404 }));
    const missing = fakeRes();
    await exportBiMessage(req, missing);
    expect(missing.statusCode).toBe(404);
  });
});

test('formata números à portuguesa no PDF', () => {
  expect(aiExport.formatValue(81.6)).toBe('81,6');
  expect(aiExport.formatValue('100.0')).toBe('100');
  expect(aiExport.formatValue('10.ª A')).toBe('10.ª A');
});

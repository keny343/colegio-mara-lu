import { shouldOfferExport } from './AdminAssistentesIA';

const metric = { id: 'x', name: 'X' };

describe('botões de exportação do BI', () => {
  test('não aparecem num valor único', () => {
    expect(shouldOfferExport({ metric, cards: [{ label: 'Alunos activos', value: 1 }] }, 'Quantos alunos activos?')).toBe(false);
  });

  test('aparecem com tabela, gráfico ou vários valores', () => {
    expect(shouldOfferExport({ metric, table: { rows: [{}, {}] } })).toBe(true);
    expect(shouldOfferExport({ metric, chart: { data: [{}, {}] } })).toBe(true);
    expect(shouldOfferExport({ metric, cards: [{}, {}, {}] })).toBe(true);
  });

  test('aparecem sempre que a pessoa pede um relatório ou ficheiro', () => {
    expect(shouldOfferExport({ metric, cards: [{ label: 'Alunos activos', value: 1 }] }, 'faz um relatório')).toBe(true);
    expect(shouldOfferExport({ metric, cards: [] }, 'exporta para Excel')).toBe(true);
  });

  test('nunca aparecem sem indicador', () => {
    expect(shouldOfferExport(null, 'relatório')).toBe(false);
    expect(shouldOfferExport({ cards: [{}, {}, {}] })).toBe(false);
  });
});

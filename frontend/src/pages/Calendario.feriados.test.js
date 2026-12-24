import { feriadosAngola } from './Calendario';

describe('Feriados nacionais de Angola', () => {
  test('datas fixas e móveis de 2026', () => {
    const f = Object.fromEntries(feriadosAngola(2026).map((x) => [x.data, x.titulo]));
    expect(f['2026-12-25']).toBe('Dia de Natal e da Família');
    expect(f['2026-11-11']).toBe('Dia da Independência Nacional');
    expect(f['2026-02-17']).toBe('Carnaval');
    expect(f['2026-04-03']).toBe('Sexta-feira Santa');
  });
});

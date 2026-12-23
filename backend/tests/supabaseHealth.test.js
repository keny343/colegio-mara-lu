const mockList = jest.fn();
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ storage: { from: () => ({ list: mockList }) } }),
}));

const { checkStorage } = require('../src/config/supabaseUpload');

describe('verificação do armazenamento (Supabase) para o /health', () => {
  test('lista um ficheiro do bucket de documentos', async () => {
    mockList.mockResolvedValueOnce({ data: [], error: null });
    await expect(checkStorage()).resolves.toBe(true);
    expect(mockList).toHaveBeenCalledWith('', { limit: 1 });
  });

  test('erro ou demora do Supabase dão falha controlada', async () => {
    mockList.mockResolvedValueOnce({ data: null, error: { message: 'Project paused' } });
    await expect(checkStorage()).rejects.toThrow('Project paused');
    mockList.mockReturnValueOnce(new Promise(() => {}));
    await expect(checkStorage(20)).rejects.toThrow('timeout');
  });
});

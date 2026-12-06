const systemGuide = require('../../../src/modules/ai/ai.systemGuide');

describe('Guia operacional do Assistente Geral', () => {
  test('não revela módulos admin a alunos', () => {
    const guide = systemGuide.buildGeneralSystemGuide('aluno');
    expect(guide).toContain('/portal');
    expect(guide).toContain('Não tem acesso às páginas /admin');
    expect(guide).not.toContain('laboratório de dados');
  });

  test('descreve módulos administrativos a administradores', () => {
    const guide = systemGuide.buildGeneralSystemGuide('admin');
    expect(guide).toContain('/admin/assistentes-ia');
    expect(guide).toContain('Assistente');
  });

  test('mock de inscrição adapta-se ao perfil', () => {
    const aluno = systemGuide.buildGeneralMockReply('aluno', 'Como faço uma inscrição?');
    const admin = systemGuide.buildGeneralMockReply('admin', 'Como faço uma inscrição?');
    expect(aluno).toContain('/portal/inscricoes');
    expect(admin).toContain('/admin/inscricoes');
  });
});

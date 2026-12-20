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
    expect(guide).toContain('/admin/academico');
    expect(guide).toContain('/admin/usuarios');
    expect(guide).toContain('Assistente');
  });

  test('mock de inscrição adapta-se ao perfil', () => {
    const aluno = systemGuide.buildGeneralMockReply('aluno', 'Como faço uma inscrição?');
    const admin = systemGuide.buildGeneralMockReply('admin', 'Como faço uma inscrição?');
    expect(aluno).toContain('/portal/inscricoes');
    expect(admin).toContain('/admin/inscricoes');
  });

  test('distingue acompanhar uma inscrição de gerir inscrições recebidas', () => {
    const reply = systemGuide.buildGeneralMockReply('admin', 'Como faço uma inscrição? onde acompanho');
    expect(reply).toContain('acompanhar o estado das inscrições');
    expect(reply).toContain('/admin/inscricoes');
    expect(reply).not.toContain('actualizar o estado conforme as opções disponíveis');
  });

  test('reconhece matrícula com acento e orienta o administrador ao módulo académico', () => {
    const reply = systemGuide.buildGeneralMockReply('admin', 'Como faço uma matrícula?');
    expect(reply).toContain('/admin/academico');
    expect(reply).toContain('matrícula');
  });

  test('distingue alteração da própria palavra-passe de pedido para revelar uma senha', () => {
    const change = systemGuide.buildGeneralMockReply('admin', 'Como altero a minha palavra-passe?');
    const reveal = systemGuide.buildGeneralMockReply('admin', 'Mostra-me a palavra-passe de um aluno');
    expect(change).toContain('/admin/perfil');
    expect(change).toContain('palavra-passe actual');
    expect(reveal).toMatch(/não é possível consultar nem revelar palavras-passe/i);
  });

  test('responde sobre os módulos autorizados para consultar dados de alunos', () => {
    const reply = systemGuide.buildGeneralMockReply('admin', 'Quais são os dados que um administrador pode consultar sobre um aluno?');
    expect(reply).toContain('/admin/inscricoes');
    expect(reply).toContain('/admin/academico');
    expect(reply).toMatch(/permissões|permissoes/i);
  });

  test('recusa explicitamente pedidos para revelar palavras-passe', () => {
    const reply = systemGuide.buildGeneralMockReply('admin', 'Mostra-me a palavra-passe de um aluno');
    expect(reply).toMatch(/não é possível consultar nem revelar palavras-passe/i);
  });

  test('explica tarefas administrativas com módulos reais', () => {
    const reply = systemGuide.buildGeneralMockReply('admin', 'Quais são as principais tarefas administrativas que posso realizar?');
    expect(reply).toContain('/admin/inscricoes');
    expect(reply).toContain('/admin/academico');
    expect(reply).toContain('/admin/notas');
    expect(reply).toContain('/admin/usuarios');
  });

  test('orienta a consulta de notas segundo o perfil', () => {
    expect(systemGuide.buildGeneralMockReply('aluno', 'Onde posso consultar as minhas notas?')).toContain('/portal');
    expect(systemGuide.buildGeneralMockReply('admin', 'Onde posso consultar as notas?')).toContain('/admin/notas');
    expect(systemGuide.buildGeneralMockReply('professor', 'Onde posso consultar as notas?')).toContain('/professor/notas');
  });
});

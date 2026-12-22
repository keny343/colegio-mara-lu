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

  test('prioriza a intenção de realizar uma nova inscrição, independentemente do perfil', () => {
    for (const role of ['aluno', 'professor', 'coordenador', 'admin']) {
      const reply = systemGuide.buildGeneralMockReply(role, 'Como faço uma inscrição?');
      expect(reply).toContain('/inscricao');
      expect(reply).toContain('cópia ou fotografia do BI');
      expect(reply).toContain('A partir da 2.ª classe');
      expect(reply).not.toContain('/admin/inscricoes');
    }
  });

  test('distingue gestão de inscrições recebidas da submissão de uma nova inscrição', () => {
    const reply = systemGuide.buildGeneralMockReply('admin', 'Como posso gerir as inscrições recebidas?');
    expect(reply).toContain('/admin/inscricoes');
    expect(reply).toContain('pedidos já submetidos');
    expect(reply).toContain('/admin/academico');
    expect(reply).not.toContain('cópia ou fotografia do BI');
  });

  test('orienta o acompanhamento de inscrição segundo o perfil', () => {
    const aluno = systemGuide.buildGeneralMockReply('aluno', 'Onde acompanho o estado da minha inscrição?');
    const admin = systemGuide.buildGeneralMockReply('admin', 'Onde acompanho as inscrições recebidas?');
    expect(aluno).toContain('/portal/inscricoes');
    expect(admin).toContain('/admin/inscricoes');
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

  test('responde a cumprimentos de forma curta, sem listar todas as rotas', () => {
    const reply = systemGuide.buildGeneralMockReply('admin', 'ola');
    expect(reply).toContain('Olá!');
    expect(reply).toContain('administrador');
    expect(reply).not.toContain('/admin/usuarios');
    expect(reply.length).toBeLessThan(250);
  });

  test('agradecimentos recebem resposta curta', () => {
    expect(systemGuide.buildGeneralMockReply('aluno', 'Obrigado')).toMatch(/^De nada\./);
  });

  describe('linguagem simples', () => {
    const TECHNICAL = /\b(401|403|429|consola|console|F12|cache|servidor|backend|back-end|API|SQL|OpenAI|DB_ANALYTICS)\b/i;

    test.each([
      ['admin', 'Não consigo guardar, dá erro 403'],
      ['professor', 'O sistema está bloqueado'],
      ['aluno', 'Como navego no menu?'],
      ['admin', 'Explica-me o sistema'],
    ])('a resposta ao perfil %s para "%s" não usa termos técnicos', (role, message) => {
      expect(systemGuide.buildGeneralMockReply(role, message)).not.toMatch(TECHNICAL);
    });

    test('mostra o nome do menu junto do endereço', () => {
      expect(systemGuide.buildGeneralMockReply('professor', 'Onde lanço as notas?'))
        .toContain('«Lançar notas» (/professor/notas)');
    });

    test('o guia enviado ao modelo já não ensina códigos de erro', () => {
      expect(systemGuide.buildGeneralSystemGuide('admin')).not.toMatch(/\b(401|403|429|OPENAI_|DB_ANALYTICS)/);
    });

    test('as instruções do Geral e do Institucional exigem linguagem simples', () => {
      const aiService = require('../../../src/modules/ai/ai.service');
      for (const assistant of ['general', 'institutional']) {
        const text = aiService.buildFullInstructions(assistant, { userRole: 'admin' });
        expect(text).toContain('LINGUAGEM SIMPLES');
        expect(text).toContain('Nunca uses termos técnicos');
      }
    });
  });
});

const aiAutonomy = require('../../../src/modules/ai/ai.autonomy');

describe('AI assistant autonomy — deterministic conversation context', () => {
  test('inherits the previous topic for a short follow-up question', () => {
    const result = aiAutonomy.resolveFollowUpMessage(
      'E onde acompanho?',
      [{ role: 'user', content: 'Como faço uma inscrição?' }]
    );
    expect(result).toContain('inscricao');
    expect(result).toContain('onde acompanho');
  });

  test('recognises a follow-up without an initial conjunction', () => {
    const result = aiAutonomy.resolveFollowUpMessage(
      'onde acompanho',
      [{ role: 'user', content: 'Como faço uma inscrição?' }]
    );
    expect(result).toContain('inscricao');
    expect(result).toContain('onde acompanho');
  });

  test('recognises a follow-up without an initial conjunction', () => {
    const result = aiAutonomy.resolveFollowUpMessage(
      'onde acompanho',
      [{ role: 'user', content: 'Como faço uma inscrição?' }]
    );
    expect(result).toContain('inscricao');
    expect(result).toContain('onde acompanho');
  });

  test('replaces an earlier trimester when the follow-up specifies a new one', () => {
    const result = aiAutonomy.resolveFollowUpMessage(
      'E no 2.º trimestre?',
      [{ role: 'user', content: 'Qual é o melhor aluno da 10.ª classe no 1.º trimestre?' }]
    );
    expect(result).toContain('10 classe');
    expect(result).toContain('2 trimestre');
    expect(result).not.toMatch(/1 trimestre/);
  });

  test('replaces the class when the follow-up explicitly names another class', () => {
    const result = aiAutonomy.resolveFollowUpMessage(
      'E na 11.ª classe?',
      [{ role: 'user', content: 'Qual é o melhor aluno da 10.ª classe no 1.º trimestre?' }]
    );
    expect(result).toContain('11 classe');
    expect(result).not.toMatch(/10 classe/);
    expect(result).toContain('1 trimestre');
  });

  test('preserves the original intent across several follow-up turns', () => {
    const result = aiAutonomy.resolveFollowUpMessage(
      'E na 11.ª classe?',
      [
        { role: 'user', content: 'Qual é o melhor aluno da 10.ª classe no 1.º trimestre?' },
        { role: 'assistant', content: 'Segue o ranking da 10.ª classe.' },
        { role: 'user', content: 'E no 2.º trimestre?' },
        { role: 'assistant', content: 'Segue o ranking do 2.º trimestre.' },
      ]
    );

    expect(result).toContain('melhor aluno');
    expect(result).toContain('11 classe');
    expect(result).toContain('2 trimestre');
    expect(result).not.toMatch(/10 classe|1 trimestre/);
  });

  test('does not combine a complete independent question with old context', () => {
    const message = 'Quantas turmas existem actualmente?';
    expect(aiAutonomy.resolveFollowUpMessage(message, [
      { role: 'user', content: 'Como faço uma inscrição?' },
    ])).toBe(message);
  });

  test('preserves a conjunction follow-up that introduces a new entity', () => {
    const result = aiAutonomy.resolveFollowUpMessage('E quantos professores?', [
      { role: 'user', content: 'Quantos alunos temos?' },
    ]);
    expect(result).toBe('quantos alunos temos e quantos professores');
  });

  test('does not treat a complete notes question as a follow-up', () => {
    const message = 'Onde consulto as notas?';
    expect(aiAutonomy.resolveFollowUpMessage(message, [
      { role: 'user', content: 'Mostra-me a palavra-passe de um aluno.' },
    ])).toBe(message);
  });

  test('uses only the most recent topic when resolving a short follow-up', () => {
    const result = aiAutonomy.resolveFollowUpMessage('E depois?', [
      { role: 'user', content: 'Mostra-me a palavra-passe de um aluno.' },
      { role: 'assistant', content: 'Não posso revelar credenciais.' },
      { role: 'user', content: 'Como faço uma inscrição?' },
    ]);
    expect(result).toContain('inscricao');
    expect(result).toContain('e depois');
    expect(result).not.toContain('palavra passe');
  });

  test('does not invent context when there is no previous user message', () => {
    expect(aiAutonomy.resolveFollowUpMessage('E no segundo trimestre?', []))
      .toBe('E no segundo trimestre?');
    expect(aiAutonomy.resolveFollowUpMessage('Onde acompanho?', []))
      .toBe('Onde acompanho?');
  });

  test('ignora cumprimentos entre a pergunta e o seguimento', () => {
    const history = [
      { role: 'user', content: 'Como faço uma inscrição?' },
      { role: 'assistant', content: 'Abra /inscricao.' },
      { role: 'user', content: 'olá' },
      { role: 'assistant', content: 'Olá!' },
      { role: 'user', content: 'Obrigado!' },
      { role: 'assistant', content: 'De nada.' },
    ];
    expect(aiAutonomy.resolveFollowUpMessage('E onde acompanho?', history))
      .toBe('como faco uma inscricao e onde acompanho');
  });

  test('reconhece conversa de circunstância sem a confundir com perguntas', () => {
    expect(aiAutonomy.isSmallTalk('Olá')).toBe(true);
    expect(aiAutonomy.isSmallTalk('Bom dia!')).toBe(true);
    expect(aiAutonomy.isSmallTalk('muito obrigado')).toBe(true);
    expect(aiAutonomy.isSmallTalk('Olá, como faço uma inscrição?')).toBe(false);
    expect(aiAutonomy.isSmallTalk('ok, e as notas?')).toBe(false);
  });
});

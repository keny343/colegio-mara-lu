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

  test('does not invent context when there is no previous user message', () => {
    expect(aiAutonomy.resolveFollowUpMessage('E no segundo trimestre?', []))
      .toBe('E no segundo trimestre?');
    expect(aiAutonomy.resolveFollowUpMessage('Onde acompanho?', []))
      .toBe('Onde acompanho?');
  });
});

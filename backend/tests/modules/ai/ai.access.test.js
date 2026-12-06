const { ASSISTANT_ACCESS, canUseAssistant, isKnownAssistant } = require('../../../src/modules/ai/ai.access');
const { REQUIRED_TABLES } = require('../../../src/modules/ai/ai.schema');

describe('AI assistant access policy', () => {
  test('allows every authenticated role to use only the general assistant', () => {
    for (const role of ['aluno', 'professor', 'coordenador', 'admin']) {
      expect(canUseAssistant(role, 'general')).toBe(true);
    }
  });

  test('restricts institutional and BI assistants to administrators', () => {
    for (const role of ['aluno', 'professor', 'coordenador']) {
      expect(canUseAssistant(role, 'institutional')).toBe(false);
      expect(canUseAssistant(role, 'bi')).toBe(false);
    }
    expect(canUseAssistant('admin', 'institutional')).toBe(true);
    expect(canUseAssistant('admin', 'bi')).toBe(true);
  });

  test('rejects unknown assistants and roles', () => {
    expect(isKnownAssistant('unknown')).toBe(false);
    expect(canUseAssistant('unknown-role', 'general')).toBe(false);
    expect(canUseAssistant('admin', 'unknown')).toBe(false);
  });

  test('schema readiness covers all six operational tables', () => {
    expect(REQUIRED_TABLES).toEqual(expect.arrayContaining([
      'ai_conversations',
      'ai_messages',
      'ai_request_audit',
      'ai_usage_budget',
      'ai_usage_reservations',
      'ai_usage_ledger',
    ]));
    expect(REQUIRED_TABLES).toHaveLength(6);
    expect(ASSISTANT_ACCESS.general).toEqual(['aluno', 'professor', 'coordenador', 'admin']);
  });
});

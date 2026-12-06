/**
 * Documentação operacional do sistema por perfil.
 * Usada pelo Assistente Geral para orientar utilizadores sem inventar módulos.
 */

const COMMON_GUIDE = [
  'O Colégio Mara e Lu usa um portal web com autenticação por email e palavra-passe.',
  'Após o login, o utilizador é encaminhado para o Portal do aluno ou para a área administrativa/staff, consoante o perfil.',
  'Mensagens de erro comuns: 401 (sessão expirada — volte a autenticar-se); 403 (sem permissão para aquele módulo); 429 (demasiados pedidos — aguarde alguns minutos).',
  'Nunca peça nem partilhe palavras-passe, tokens ou chaves API.',
  'Para questões administrativas concretas (propinas, prazos oficiais, casos individuais), oriente o utilizador a contactar a administração.',
].join(' ');

const ROLE_GUIDES = Object.freeze({
  aluno: [
    'Perfil autenticado: aluno.',
    'Módulos disponíveis no Portal (/portal): notas e desempenho, faltas, materiais didácticos, plano curricular, calendário, mensagens, documentos, notificações, perfil, gestão de alunos associados e inscrições.',
    'Inscrição pública: /inscricao. Depois de criada, o aluno acompanha o estado em /portal/inscricoes.',
    'Consulta de notas e faltas: Portal → secções de desempenho académico e faltas.',
    'Materiais e plano curricular: /portal/materiais e /portal/plano-curricular.',
    'Não tem acesso às páginas /admin nem aos assistentes Institucional e BI. Pode utilizar o Assistente Geral em /assistente.',
  ].join(' '),
  professor: [
    'Perfil autenticado: professor.',
    'Área principal: Portal do professor e, quando autorizado, lançamento de notas e materiais.',
    'Pode gerir materiais didácticos das turmas atribuídas e consultar alunos das suas turmas.',
    'O lançamento de notas depende das permissões e turmas/disciplinas atribuídas.',
    'Não deve receber orientações sobre administração global de utilizadores, séries ou laboratório de dados.',
  ].join(' '),
  coordenador: [
    'Perfil autenticado: coordenador.',
    'Acede à área /admin com âmbito limitado (curso e/ou nível coordenado).',
    'Pode acompanhar inscrições, utilizadores no âmbito, académico, notas (quando autorizado) e plano curricular.',
    'Não deve receber orientações sobre módulos exclusivos de administrador (séries globais, lab de dados, assistentes Institucional e BI) salvo se o sistema as mostrar ao seu perfil. Pode utilizar o Assistente Geral em /assistente.',
  ].join(' '),
  admin: [
    'Perfil autenticado: administrador.',
    'Área /admin: painel, inscrições, utilizadores, séries, académico, notas, plano curricular, perfil, mensagens, laboratório de dados e Assistentes IA (/admin/assistentes-ia).',
    'Assistente Geral: /assistente. Assistentes Institucional e BI: /admin/assistentes-ia.',
    'Pode orientar sobre activação de OpenAI (OPENAI_ENABLED + OPENAI_API_KEY no backend) e ligação analítica DB_ANALYTICS_* sem revelar segredos.',
  ].join(' '),
});

const OUT_OF_SCOPE = [
  'Se a pergunta estiver fora do âmbito do sistema escolar (política, entretenimento, dados pessoais de terceiros, hacking, etc.), diga claramente a limitação e redireccione para o uso do portal.',
  'Não invente ecrãs, botões ou procedimentos que não existam nesta documentação.',
  'Não revele funcionalidades de perfis diferentes do perfil autenticado.',
].join(' ');

function buildGeneralSystemGuide(userRole) {
  const role = ROLE_GUIDES[userRole] ? userRole : 'aluno';
  return [
    COMMON_GUIDE,
    ROLE_GUIDES[role],
    OUT_OF_SCOPE,
    `Adapte sempre a resposta ao perfil "${role}". Não descreva operações administrativas a quem não é administrador.`,
  ].join('\n\n');
}

function buildGeneralMockReply(userRole, message) {
  const role = ROLE_GUIDES[userRole] ? userRole : 'aluno';
  const normalized = String(message || '').toLocaleLowerCase('pt-PT');

  if (/inscri|matricul/.test(normalized)) {
    if (role === 'aluno') {
      return [
        'Estou em modo de demonstração (OpenAI não activada).',
        'Para inscrição: aceda a /inscricao (pública) ou a /portal/inscricoes no Portal.',
        'Acompanhe o estado (pendente, em análise, aprovada, rejeitada ou cancelada) em Minhas Inscrições.',
        'Para matrícula académica após aprovação, a administração/coordenação trata o processo no módulo Académico.',
      ].join(' ');
    }
    return [
      'Estou em modo de demonstração (OpenAI não activada).',
      'Inscrições: /admin/inscricoes (staff). Matrículas e turmas: /admin/academico.',
      'Confirme sempre o estado real no sistema; não invento calendários nem propinas.',
    ].join(' ');
  }

  if (/nota|avalia|falta/.test(normalized)) {
    if (role === 'aluno') {
      return [
        'Estou em modo de demonstração.',
        'Consulte notas e desempenho no Portal (/portal) e faltas em /portal/faltas.',
        'Os períodos usados no sistema são 1PP, 1PT, 2PP, 2PT, 3PP e 3PT.',
      ].join(' ');
    }
    return [
      'Estou em modo de demonstração.',
      'Lançamento e consulta de notas: /admin/notas (quando o perfil tiver permissão).',
      'Faltas e materiais dependem das turmas atribuídas.',
    ].join(' ');
  }

  if (/naveg|como usar|onde fica|módulo|modulo|menu/.test(normalized)) {
    return [
      'Estou em modo de demonstração.',
      buildGeneralSystemGuide(role).split('\n\n')[1],
      'Quando a API da OpenAI estiver activada, responderei com mais detalhe contextual.',
    ].join(' ');
  }

  if (/erro|403|401|429|não consigo|nao consigo|bloquead/.test(normalized)) {
    return [
      'Estou em modo de demonstração.',
      '401: sessão expirada — volte a autenticar-se.',
      '403: o seu perfil não tem permissão para esse módulo.',
      '429: limite temporário de pedidos — aguarde e tente de novo.',
      'Se o problema continuar, contacte a administração com a hora e a página onde ocorreu.',
    ].join(' ');
  }

  return [
    'Sou o Assistente Geral do Colégio Mara e Lu, em modo de demonstração (OpenAI não activada).',
    `O seu perfil actual é "${role}". Posso orientar sobre os módulos disponíveis para este perfil.`,
    'Pergunte, por exemplo, como fazer uma inscrição, onde ver notas, ou o que significa um erro 403.',
    'Não invento dados académicos nem procedimentos que não existam no sistema.',
  ].join(' ');
}

module.exports = {
  COMMON_GUIDE,
  ROLE_GUIDES,
  buildGeneralSystemGuide,
  buildGeneralMockReply,
};

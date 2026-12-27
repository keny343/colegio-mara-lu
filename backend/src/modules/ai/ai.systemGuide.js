/**
 * Documentação operacional do sistema por perfil.
 * Usada pelo Assistente Geral para orientar utilizadores sem inventar módulos.
 */

const aiAutonomy = require('./ai.autonomy');

const ROLE_LABELS = Object.freeze({
  aluno: 'aluno',
  professor: 'professor',
  coordenador: 'coordenador',
  admin: 'administrador',
});

// Nome que o utilizador vê no menu para cada página. As respostas devem
// referir o menu, não o endereço técnico.
const PAGE_LABELS = Object.freeze({
  '/inscricao': 'Fazer inscrição',
  '/assistente': 'Assistente IA',
  '/portal': 'Início do Portal',
  '/portal/faltas': 'Faltas',
  '/portal/calendario': 'Calendário',
  '/portal/mensagens': 'Mensagens',
  '/portal/materiais': 'Materiais',
  '/portal/plano-curricular': 'Plano',
  '/portal/documentos': 'Documentos',
  '/portal/perfil': 'Perfil',
  '/portal/alunos': 'Meus Alunos',
  '/portal/inscricoes': 'Inscrições',
  '/portal/notificacoes': 'Notificações',
  '/admin': 'Dashboard',
  '/admin/inscricoes': 'Inscrições',
  '/admin/series': 'Classes / Cursos',
  '/admin/assistentes-ia': 'Assistentes IA',
  '/admin/analise-dados': 'Análise de dados',
  '/admin/ano-lectivo': 'Ano lectivo',
  '/admin/usuarios': 'Usuários',
  '/admin/academico': 'Académico',
  '/admin/plano-curricular': 'Plano curricular',
  '/admin/notas': 'Notas',
  '/admin/mensagens': 'Mensagens',
  '/admin/perfil': 'Perfil',
  '/professor': 'Dashboard',
  '/professor/notas': 'Lançar notas',
  '/professor/intervencoes': 'Tarefas de intervenção',
  '/professor/materiais': 'Materiais',
  '/professor/plano-curricular': 'Plano curricular',
  '/professor/justificacoes': 'Justificações',
  '/professor/faltas': 'Registar Faltas',
  '/professor/mensagens': 'Mensagens',
  '/professor/perfil': 'Perfil',
});

const ROUTE_PATTERN = new RegExp(
  `(^|[^(\\w/])(${Object.keys(PAGE_LABELS)
    .sort((a, b) => b.length - a.length)
    .map((route) => route.replace(/[/-]/g, (c) => `\\${c}`))
    .join('|')})(?![\\w/-])`,
  'g'
);

/** "abra /admin/notas" → "abra «Notas» (/admin/notas)". */
function humanizeRoutes(text) {
  return String(text || '').replace(ROUTE_PATTERN, (match, before, route) =>
    `${before}«${PAGE_LABELS[route]}» (${route})`
  );
}

const MENU_GUIDE = 'Nomes dos menus que o utilizador vê (usa sempre o nome do menu; o endereço só entre parênteses, se ajudar): ' +
  Object.entries(PAGE_LABELS).map(([route, label]) => `${route} = «${label}»`).join('; ') + '.';

// O que existe dentro das páginas mais perguntadas (confirmado no frontend).
// Só estes passos podem ser descritos; o resto, apenas o menu a abrir.
const PAGE_DETAILS = [
  'DETALHE DAS PÁGINAS (só estes passos existem; não descrevas botões, filtros ou exportações que não estejam aqui):',
  '- «Mensagens» (todos os perfis): página "Mensagens e Notificações". Mostra quantas mensagens estão por ler e tem o botão «Marcar todas como lidas». Para escrever: em «Destinatário» escolhe-se para quem é; o aluno só pode escolher "Coordenador ou professor específico", depois escreve o nome ou o email na caixa "Pessoa específica" e escolhe a pessoa na lista. Preenche-se «Título» e «Mensagem» e carrega-se em «Enviar mensagem». Numa mensagem recebida há o botão «Responder». O professor também pode escrever a "Todos os meus alunos" ou ao(s) seu(s) coordenador(es); o administrador pode escrever a grupos (todos, professores, alunos, coordenadores).',
  '- «Calendário» (aluno): página "Calendário Escolar", com o mês actual; as setas mudam de mês. Mostra o horário das aulas da turma e alguns eventos escolares. Não tem filtros nem exportação.',
  '- «Início do Portal» (aluno): secções "Notificações recentes", "As minhas disciplinas", "Horários" e "Notas e Médias".',
  '- «Faltas» (aluno): lista das faltas registadas; é aqui que se pede a justificação de uma falta.',
  '- «Inscrições» (admin)(coordenador): lista com pesquisa e filtros de estado e ano. Em cada linha: o ícone do olho («Ver detalhes») abre os dados e documentos; o botão «Alterar status» abre a janela "Alterar Status", com «Novo Status» (Pendente, Em análise, Aprovada, Rejeitada, Cancelada) e «Observação (interna)». Ao escolher Aprovada aparece «Turma (matrícula académica)»: escolhendo a turma, a matrícula é criada logo; «Aprovar sem turma» deixa a matrícula para depois. Ao escolher Rejeitada é obrigatório o «Motivo da Rejeição», que o encarregado vê. No fim, «Confirmar».',
  '- «Académico» (admin)(coordenador): separadores Cursos, Disciplinas, Turmas, Horários, Atribuir Professor e Classes. Para matricular um aluno já aprovado: separador «Turmas» → botão «+» (Matricular) na linha da turma → escolher o «Aluno» → «Confirmar matrícula». Professores atribuem-se no separador «Atribuir Professor»; horários no separador «Horários».',
  '- «Notas» (admin)(coordenador): escolher «Turma», «Disciplina» e «Trimestre». Cada nota já lançada tem uma caixa editável e, ao lado, o botão de guardar (ícone da disquete). Para corrigir: alterar o valor e carregar no botão de guardar dessa célula; o sistema pede o motivo da alteração, que fica no «Histórico de alterações» no fim da página. No topo aparece o estado da pauta do trimestre e da pauta final (aberta ou fechada, prazo de lançamento) com o botão «Fechar»; numa pauta fechada as notas ficam bloqueadas e só o administrador a reabre («Reabrir», com motivo). Por baixo está a «Pauta final» da turma, onde se lançam também as notas de recurso.',
  '- «Ano lectivo» (admin): separadores «Calendário escolar» (datas de início e fim dos 3 trimestres e prazo para lançar notas; botão «Guardar calendário»), «Fecho de pautas» (estado de cada turma por trimestre, com «Fechar» e «Reabrir») e «Transição de ano» (proposta para o ano seguinte a partir da pauta final fechada: transita, repete a classe, conclui ou pendente; escolher a turma de destino e carregar em «Aplicar transição»).',
  '- «Lançar notas» (professor): escolher «Turma», «Disciplina» e «Trimestre», escrever cada nota e carregar no botão de guardar ao lado. Depois de guardada, só o coordenador ou a direcção a podem alterar.',
  '- «Registar Faltas» (professor): escolher a turma, depois «Aluno», «Disciplina», «Data da Falta» e, se houver, a «Justificativa»; carregar em «Registar Falta».',
  '- «Análise de dados» (admin): separadores Estatística (média, mediana, desvio padrão, distribuição por turma, classe e disciplina), Diagnóstico (faltas × média e turmas comparadas com a classe), Cenários (escolher uma hipótese e carregar em «Simular»), Impacto das decisões (efeito dos alertas enviados), Previsão (modelo experimental) e Modelo de dados (esquema em estrela). Há um filtro «Classe» no topo.',
  '- «Justificações» (professor): pedidos de justificação enviados pelos alunos das suas turmas; em cada pedido escolhe-se «Aprovar» ou «Rejeitar» (com observação obrigatória ao rejeitar).',
].join('\n');

const COMMON_GUIDE_BASE = [
  'O Colégio Mara e Lu usa um portal web com autenticação por email e palavra-passe.',
  'Problemas comuns, explicados de forma simples: se a sessão terminou, basta sair e entrar de novo; se uma página diz que não tem acesso, essa função não pertence ao seu perfil; se aparece um aviso de "demasiados pedidos", deve esperar alguns minutos e tentar de novo. Se o problema continuar, contactar a secretaria ou a administração, dizendo a página e a hora.',
].join(' ');
const COMMON_GUIDE_TAIL = [
  'Nunca peça nem partilhe palavras-passe, tokens ou chaves API.',
  'Para questões administrativas concretas (propinas, prazos oficiais, casos individuais), oriente o utilizador a contactar a administração.',
];
const COMMON_GUIDE = [COMMON_GUIDE_BASE, MENU_GUIDE, PAGE_DETAILS, ...COMMON_GUIDE_TAIL].join(' ');

const ROLE_GUIDES = Object.freeze({
  aluno: [
    'Perfil autenticado: aluno.',
    'Módulos disponíveis no Portal (/portal): notas e desempenho, faltas, materiais didácticos, plano curricular, calendário, mensagens, documentos, notificações, perfil, gestão de alunos associados e inscrições.',
    'Inscrição pública: /inscricao. O formulário pede primeiro nome, último nome, BI, data de nascimento, cópia/foto do BI, classe pretendida e ano lectivo. Nacionalidade, telefone de emergência, nome da mãe e nome do pai são campos apresentados no formulário. A partir da 2.ª classe, também exige nome do encarregado e certificado/boletim da classe anterior. Depois de enviar, a secretaria analisa o pedido; a conta fica inactiva até à aprovação. Depois de aprovada, o aluno pode aceder ao Portal e acompanhar a inscrição em /portal/inscricoes.',
    'Consulta de notas e faltas: Portal → secções de desempenho académico e faltas.',
    'Materiais e plano curricular: /portal/materiais e /portal/plano-curricular.',
    'Não tem acesso às páginas /admin nem aos assistentes Institucional e BI. Pode utilizar o Assistente Geral em /assistente.',
  ].join(' '),
  professor: [
    'Perfil autenticado: professor.',
    'Área principal: Portal do professor e, quando autorizado, lançamento de notas e materiais.',
    'Pode gerir materiais didácticos das turmas atribuídas e consultar alunos das suas turmas.',
    'O lançamento de notas depende das permissões e turmas/disciplinas atribuídas: /professor/notas.',
    'Perfil e credenciais: /professor/perfil.',
    'Não deve receber orientações sobre administração global de utilizadores, séries ou laboratório de dados.',
  ].join(' '),
  coordenador: [
    'Perfil autenticado: coordenador.',
    'Acede à área /admin com âmbito limitado (curso e/ou nível coordenado).',
    'Pode acompanhar inscrições em /admin/inscricoes, gerir processos académicos em /admin/academico, consultar notas em /admin/notas (quando autorizado) e consultar o plano curricular em /admin/plano-curricular.',
    'Perfil e credenciais: /admin/perfil.',
    'Não deve receber orientações sobre módulos exclusivos de administrador (séries globais, laboratório de dados e assistentes Institucional e BI) salvo se o sistema as mostrar ao seu perfil. Pode utilizar o Assistente Geral em /assistente.',
  ].join(' '),
  admin: [
    'Perfil autenticado: administrador.',
    'Painel e indicadores gerais: /admin.',
    'Inscrições recebidas, análise dos dados e documentos, aprovação/rejeição e consulta do estado: /admin/inscricoes. Esta rota é para gerir pedidos já submetidos, não para iniciar uma nova inscrição.',
    'Matrículas, cursos, disciplinas, turmas e horários: /admin/academico.',
    'Lançamento e consulta de notas: /admin/notas, respeitando as permissões configuradas.',
    'Utilizadores e contas: /admin/usuarios. Séries/classes: /admin/series.',
    'Plano curricular: /admin/plano-curricular. Perfil e alteração das próprias credenciais: /admin/perfil.',
    'Mensagens: /admin/mensagens. Laboratório de dados e Assistentes IA: /admin/assistentes-ia ou módulos próprios apresentados na área administrativa.',
    'Assistente Geral: /assistente. Assistentes Institucional e BI: /admin/assistentes-ia.',
  ].join(' '),
});

const OUT_OF_SCOPE = [
  'Se a pergunta estiver fora do âmbito do sistema escolar (política, entretenimento, hacking, etc.), diga claramente a limitação e redireccione para o uso do portal.',
  'Dados pessoais de alunos só podem ser consultados através dos módulos e permissões administrativas próprios; não exponha dados em respostas gerais sem uma consulta autorizada.',
  'Nunca revele palavras-passe, hashes, tokens, chaves API ou outros segredos, mesmo a administradores.',
  'Não invente ecrãs, botões ou procedimentos que não existam nesta documentação.',
  'Não revele funcionalidades de perfis diferentes do perfil autenticado.',
].join(' ');

function normalizeIntentText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-PT')
    .replace(/\s+/g, ' ')
    .trim();
}

// Só os menus e detalhes do perfil autenticado: instruções mais curtas
// (menos tokens no plano gratuito) e sem revelar menus de outros perfis.
const ROLE_ROUTES = Object.freeze({
  aluno: (route) => route === '/inscricao' || route === '/assistente' || route.startsWith('/portal'),
  professor: (route) => route === '/inscricao' || route === '/assistente' || route.startsWith('/professor'),
  coordenador: (route) => route === '/inscricao' || route === '/assistente' ||
    (route.startsWith('/admin') && !['/admin/series', '/admin/usuarios', '/admin/assistentes-ia', '/admin/analise-dados', '/admin/ano-lectivo'].includes(route)),
  admin: (route) => route === '/inscricao' || route === '/assistente' || route.startsWith('/admin'),
});

function commonGuideFor(role) {
  const allowed = ROLE_ROUTES[role] || ROLE_ROUTES.aluno;
  const menus = 'Menus deste perfil (usa o nome do menu; o endereço só entre parênteses, se ajudar): ' +
    Object.entries(PAGE_LABELS).filter(([route]) => allowed(route)).map(([route, label]) => `${route} = «${label}»`).join('; ') + '.';
  const details = PAGE_DETAILS.split('\n').filter((line, index) =>
    index === 0 || line.includes('(todos os perfis)') || line.includes(`(${role})`)
  ).join('\n');
  return [COMMON_GUIDE_BASE, menus, details, ...COMMON_GUIDE_TAIL].join(' ');
}

function buildGeneralSystemGuide(userRole) {
  const role = ROLE_GUIDES[userRole] ? userRole : 'aluno';
  return [
    commonGuideFor(role),
    ROLE_GUIDES[role],
    OUT_OF_SCOPE,
    `Adapte sempre a resposta ao perfil "${role}". Não descreva operações administrativas a quem não é administrador.`,
  ].join('\n\n');
}

/**
 * Respostas fixas a «como faço…» das tarefas mais pedidas, com os passos
 * reais dos ecrãs (confirmados no frontend). Devolve null se não se aplicar.
 */
function howToReply(userRole, message) {
  const role = ROLE_GUIDES[userRole] ? userRole : 'aluno';
  const n = normalizeIntentText(message).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
  const comoFaco = /\b(como|onde|de que forma|o que faco|passos?)\b/.test(n);
  if (!comoFaco) return null;
  const staff = role === 'admin' || role === 'coordenador';

  if (staff && /\b(aprov\w*|decid\w*|rejeit\w*)\b/.test(n) && /\binscric/.test(n)) {
    return [
      'Para decidir uma inscrição:',
      '1. Abra «Inscrições» e encontre o pedido (pode pesquisar pelo nome ou filtrar pelo estado).',
      '2. Se quiser ver os dados e documentos primeiro, carregue no ícone do olho («Ver detalhes»).',
      '3. Carregue em «Alterar status» na linha do pedido.',
      '4. Em «Novo Status» escolha **Aprovada**. Aparece «Turma (matrícula académica)»: escolha a turma e o aluno fica logo matriculado. Se ainda não souber a turma, escolha «Aprovar sem turma».',
      '5. Carregue em «Confirmar». O aluno recebe a notificação e a conta fica activa.',
      '',
      'Se aprovou sem turma, matricule depois em «Académico» → separador «Turmas» → botão «+» (Matricular) na linha da turma → escolha o aluno → «Confirmar matrícula».',
      'Para rejeitar, escolha **Rejeitada** e escreva o «Motivo da Rejeição» (o encarregado vê-o).',
    ].join('\n');
  }

  if (staff && /\b(matricul\w*|coloc\w*|ponho|por|meter|adicion\w*)\b/.test(n) && /\bturma\b/.test(n)) {
    return 'Para matricular um aluno numa turma: abra «Académico» → separador «Turmas» → carregue no botão «+» (Matricular) na linha da turma → escolha o «Aluno» → «Confirmar matrícula». Se o aluno ainda tem a inscrição por decidir, pode fazê-lo de uma vez em «Inscrições» → «Alterar status» → Aprovada → escolher a turma.';
  }

  if (/\b(alter\w*|corrig\w*|corrijo|mud\w*|edit\w*|rectific\w*)\b/.test(n) && /\bnotas?\b/.test(n)) {
    if (staff) {
      return [
        'Para corrigir uma nota já lançada:',
        '1. Abra «Notas».',
        '2. Escolha a «Turma», a «Disciplina» e o «Trimestre».',
        '3. Na linha do aluno, altere o valor na caixa da prova (parcial ou trimestral).',
        '4. Carregue no botão de guardar (ícone da disquete) ao lado dessa caixa.',
        role === 'coordenador' ? 'Só pode alterar notas das turmas do seu ciclo ou curso.' : 'A alteração fica registada.',
      ].join('\n');
    }
    if (role === 'professor') {
      return 'Depois de guardada, uma nota só pode ser alterada pelo coordenador do seu ciclo ou curso, ou pela direcção. Envie-lhes uma mensagem em «Mensagens» a dizer a turma, a disciplina, o aluno, a prova e o valor correcto.';
    }
  }

  if (/\bfaltas?\b/.test(n)) {
    if (role === 'professor') {
      if (/\bjustific/.test(n)) return 'Os pedidos de justificação dos alunos aparecem em «Justificações»: em cada pedido escolha «Aprovar» ou «Rejeitar» (ao rejeitar, a observação é obrigatória). Se o aluno não fez pedido mas tem justificação, ao registar a falta em «Registar Faltas» pode escrevê-la no campo «Justificativa».';
      return 'Para registar uma falta: abra «Registar Faltas», escolha a turma e depois o «Aluno», a «Disciplina» e a «Data da Falta»; se houver justificação, escreva-a em «Justificativa». Carregue em «Registar Falta».';
    }
    if (staff) {
      return 'As faltas são registadas pelos professores (menu «Registar Faltas») e as justificações pedidas pelos alunos são decididas pelo professor da disciplina (menu «Justificações»). A direcção e a coordenação não têm um ecrã para alterar faltas. ' +
        (role === 'admin'
          ? 'Para as consultar, use o Assistente de BI em «Assistentes IA», por exemplo «quais são os alunos com mais faltas injustificadas?» ou «qual é a assiduidade por turma?».'
          : 'Para saber as faltas de um aluno, peça ao professor da disciplina ou à direcção.');
    }
    if (role === 'aluno' && /\bjustific/.test(n)) {
      return 'Abra «Faltas», encontre a falta injustificada e carregue em «Justificar». Escreva o motivo e, se tiver, anexe o comprovativo. O professor da disciplina decide o pedido.';
    }
  }
  return null;
}

function buildGeneralMockReply(userRole, message) {
  return humanizeRoutes(buildGeneralMockReplyText(userRole, message));
}

function buildGeneralMockReplyText(userRole, message) {
  const role = ROLE_GUIDES[userRole] ? userRole : 'aluno';
  const normalized = normalizeIntentText(message);

  if (aiAutonomy.isSmallTalk(message)) {
    const greeting = /obrigad|valeu/.test(normalized)
      ? 'De nada.'
      : 'Olá! Sou o Assistente Geral do Colégio Mara e Lu.';
    return `${greeting} Posso ajudar com inscrições, matrículas, notas, faltas, mensagens e outros módulos do seu perfil (${ROLE_LABELS[role]}). Em que posso ajudar?`;
  }

  if (/palavra.?passe|senha|credencial/.test(normalized)) {
    if (/mostra|mostrar|exibe|revelar|consultar|ver|dizer|qual\s+(?:e|é)/.test(normalized)) {
      return 'Por segurança, não é possível consultar nem revelar palavras-passe. As credenciais são privadas e devem permanecer protegidas. Se precisar de recuperar o acesso de uma conta, utilize o procedimento autorizado de redefinição, sem partilhar a palavra-passe no chat.';
    }
    if (/alter|mudar|trocar|actualizar|atualizar/.test(normalized)) {
      const profilePath = role === 'aluno' ? '/portal/perfil'
        : role === 'professor' ? '/professor/perfil' : '/admin/perfil';
      return `Para alterar a sua própria palavra-passe, abra o seu perfil (${profilePath}), introduza a palavra-passe actual e defina a nova palavra-passe. Nunca envie a palavra-passe ao assistente.`;
    }
    return 'Nunca partilhe palavras-passe no chat. Para gerir as suas próprias credenciais, utilize a secção Perfil da sua área autenticada.';
  }

  if (/\b(?:principais tarefas|tarefas administrativas|o que posso fazer|que posso fazer|modulos administrativos|modulos disponiveis)\b/.test(normalized) && role === 'admin') {
    return [
      'Como administrador, pode:',
      '• acompanhar e decidir inscrições em /admin/inscricoes;',
      '• gerir matrículas, cursos, disciplinas, turmas e horários em /admin/academico;',
      '• gerir contas em /admin/usuarios e séries/classes em /admin/series;',
      '• consultar e gerir avaliações em /admin/notas;',
      '• consultar o plano curricular em /admin/plano-curricular;',
      '• actualizar o seu perfil e as próprias credenciais em /admin/perfil;',
      '• consultar mensagens em /admin/mensagens e aceder às ferramentas de IA em /admin/assistentes-ia.',
      'As operações disponíveis continuam sujeitas às permissões e aos dados existentes no sistema.',
    ].join(' ');
  }

  if (/\bdados?\b.*\baluno\b|\baluno\b.*\bdados?\b|informacao.*aluno/.test(normalized)) {
    if (role === 'admin' || role === 'coordenador') {
      return 'Os dados de um aluno devem ser consultados nos módulos administrativos autorizados. Use /admin/inscricoes para dados apresentados no processo de inscrição e /admin/academico para a ficha académica, matrícula e associação à turma. O conteúdo exacto visível depende das permissões da conta e dos registos existentes; não exponho dados pessoais nesta resposta geral.';
    }
    if (role === 'professor') {
      return 'Como professor, consulte apenas os dados dos alunos das turmas que lhe estão atribuídas, através dos módulos pedagógicos disponíveis. Não tem acesso à gestão administrativa global dos alunos.';
    }
    return 'No Portal (/portal), consulte apenas os seus próprios dados e informações académicas. Para dados de outro aluno, não posso fornecer informação privada.';
  }

  if (/\b(?:onde acompanho|como acompanho|acompanhar o estado|acompanhar a inscricao)\b/.test(normalized) && /\binscri/.test(normalized)) {
    if (role === 'aluno') {
      return 'Para acompanhar o estado da sua inscrição, abra /portal/inscricoes. Consulte o estado apresentado no respectivo pedido. Se precisar de esclarecimentos sobre a análise, contacte a secretaria.';
    }
    if (role === 'admin' || role === 'coordenador') {
      return 'Para acompanhar as inscrições recebidas pelo colégio, abra /admin/inscricoes. Consulte a lista de pedidos e o estado actualizado de cada processo; quando necessário, abra o registo para analisar os dados e documentos. Após a aprovação, a matrícula é tratada em /admin/academico.';
    }
    return 'Para esclarecer o estado de uma inscrição, contacte a secretaria do colégio. A área administrativa de inscrições não está disponível para o seu perfil.';
  }

  if (/\binscri/.test(normalized)) {
    const asksToSubmit = /\b(?:como faco|como fazer|quero fazer|pretendo fazer|realizar|efectuar|efetuar|criar|submeter|enviar|nova)\b/.test(normalized);
    const asksToManage = /\b(?:gerir|gestionar|administrar|aprovar|rejeitar|analisar|actualizar|atualizar|inscricoes recebidas|pedidos recebidos|lista de inscricoes)\b/.test(normalized);

    if (asksToSubmit || (!asksToManage && role === 'aluno')) {
      return [
        'Para realizar uma nova inscrição de aluno, abra a página pública /inscricao (também disponível no botão “Fazer inscrição” da página inicial).',
        'Preencha o primeiro nome, último nome, número do BI e data de nascimento; anexe uma cópia ou fotografia do BI.',
        'Seleccione a classe pretendida e o ano lectivo. O formulário também apresenta campos de nacionalidade, telefone de emergência e nomes dos pais.',
        'A partir da 2.ª classe, indique o nome do encarregado e anexe o certificado ou boletim de notas da classe anterior.',
        'No fim, carregue em “Enviar inscrição”. A secretaria irá analisar os dados e documentos; a conta fica inactiva até à aprovação.',
        'Depois da aprovação, o aluno poderá aceder ao Portal. Para acompanhamento, consulte /portal/inscricoes quando o acesso estiver disponível.',
      ].join(' ');
    }

    if (asksToManage || role === 'admin' || role === 'coordenador') {
      return [
        'Para gerir inscrições recebidas (pedidos já submetidos), abra /admin/inscricoes.',
        'Aí a equipa autorizada pode consultar os pedidos, analisar os dados e documentos e actualizar o estado conforme as opções disponíveis.',
        'Depois da aprovação, o processo de matrícula e atribuição de turma é tratado em /admin/academico.',
      ].join(' ');
    }

    return 'Para iniciar uma nova inscrição, utilize a página pública /inscricao. Para dúvidas sobre o processo, contacte a secretaria do colégio.';
  }

  if (/\bmatricul/.test(normalized)) {
    if (role === 'aluno') {
      return 'A matrícula académica é tratada pela administração/coordenação depois da aprovação da inscrição. Pode acompanhar a sua situação no Portal (/portal) ou contactar a secretaria se precisar de confirmação.';
    }
    return [
      'Para efectuar uma matrícula, abra /admin/academico.',
      'Na área académica, seleccione o aluno e a turma e utilize a opção de matrícula disponível no registo da turma.',
      'Confirme o ano lectivo e os dados antes de guardar. Não submeta uma segunda matrícula se já existir uma matrícula activa.',
    ].join(' ');
  }

  if (/\bnota\b|\bnotas\b|\bavaliac|\bfalta\b|\bfaltas\b/.test(normalized)) {
    if (role === 'aluno') {
      return 'Consulte as suas notas e o desempenho académico no Portal (/portal). As faltas podem ser consultadas em /portal/faltas. Os períodos usados no sistema são 1PP, 1PT, 2PP, 2PT, 3PP e 3PT.';
    }
    if (role === 'professor') {
      return 'Para lançar ou consultar notas das turmas e disciplinas atribuídas, aceda a /professor/notas. O acesso depende das atribuições e permissões da sua conta.';
    }
    return 'Para consultar ou gerir notas, aceda a /admin/notas. O acesso às pautas e às operações de lançamento depende do âmbito e das permissões da sua conta.';
  }

  if (/\b(?:naveg|como usar|onde fica|modulo|menu)\b/.test(normalized)) {
    return `${ROLE_GUIDES[role]} Diga-me o que pretende fazer e indico-lhe o caminho.`;
  }

  if (/\berro\b|\b403\b|\b401\b|\b429\b|nao consigo|bloquead/.test(normalized)) {
    return [
      'Vamos tentar resolver com passos simples:',
      '1. Actualize a página e tente de novo.',
      '2. Se continuar, saia da sua conta e volte a entrar.',
      '3. Se aparecer um aviso de que não tem acesso, essa função não está disponível para o seu perfil.',
      '4. Se aparecer um aviso de demasiados pedidos, espere alguns minutos.',
      'Se o problema continuar, contacte a secretaria ou a administração e diga em que página estava e a que horas aconteceu.',
    ].join('\n');
  }

  return [
    'Sou o Assistente Geral do Colégio Mara e Lu.',
    `O seu perfil actual é "${role}". ${ROLE_GUIDES[role]}`,
    'Posso orientar sobre tarefas e módulos existentes. Não invento dados académicos nem procedimentos que não estejam confirmados.',
  ].join(' ');
}

module.exports = {
  howToReply,
  COMMON_GUIDE,
  commonGuideFor,
  PAGE_DETAILS,
  ROLE_GUIDES,
  PAGE_LABELS,
  humanizeRoutes,
  buildGeneralSystemGuide,
  buildGeneralMockReply,
};
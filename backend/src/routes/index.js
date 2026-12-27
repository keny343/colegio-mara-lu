const express = require('express');
const aiRoutes = require('../modules/ai/ai.routes');
const {
  listProfessorTasks,
  startProfessorTask,
} = require('../modules/ai/ai.interventions.controller');
const router = express.Router();

// ASSISTENTES IA (autorização por perfil dentro do módulo)
router.use('/assistants', aiRoutes);
const path = require('path');
const fs = require('fs');
const { authMiddleware, adminMiddleware, staffMiddleware, professorMiddleware, notasAccessMiddleware } = require('../middleware/auth');

const UPLOADS_DIR = path.join(__dirname, '..', '..', 'uploads');

// Download autenticado de ficheiros locais legados (sem exposição pública)
router.get('/arquivos/:arquivo(*)', authMiddleware, (req, res) => {
  try {
    const segments = String(req.params.arquivo).split('/').filter(s => s && s !== '..');
    const filePath = path.join(UPLOADS_DIR, ...segments);
    if (!filePath.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(403).json({ message: 'Caminho inválido.' });
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return res.status(404).json({ message: 'Ficheiro não encontrado.' });
    }
    return res.sendFile(filePath, { headers: { 'X-Content-Type-Options': 'nosniff' } });
  } catch (err) {
    console.error('[arquivos] ERRO:', err.message);
    return res.status(500).json({ message: 'Erro ao servir ficheiro.' });
  }
});

const { login, logout, perfil, atualizarPerfil, uploadAvatar, atualizarFotoPerfil, atualizarCredenciais } = require('../controllers/authController');
const { inscreverAluno, uploadPublicInscricao } = require('../controllers/publicController');
const { listarAlunos, criarAluno, atualizarAluno, removerAluno } = require('../controllers/alunosController');
const { minhasInscricoes, criarInscricao, cancelarInscricao, listarTodas, detalhesInscricao, atualizarStatus, dashboardStats } = require('../controllers/inscricoesController');
const { listarSeries, criarSerie, atualizarSerie, deletarSerie, upload, enviarDocumento, atualizarDocumento, listarMeusDocumentos, listarUsuarios, listarEquipaCoordenador, criarUsuario, atualizarUsuario, designarCoordenador, minhasNotificacoes, marcarNotificacaoLida, enviarNotificacao, listarContatosPermitidos, listarConversa, sincronizarVagasSeries } = require('../controllers/extrasController');
const {
  listarCursos, criarCurso, atualizarCurso, removerCurso,
  listarDisciplinas, criarDisciplina, atualizarDisciplina,
  listarTurmas, criarTurma, atualizarTurma,
  atribuirProfessor,
  minhasDisciplinas, listarDisciplinasDaTurma, alunosDaTurma,
  lancarFalta,   listarTodosHorarios, listarHorariosTurma, criarHorario, removerHorario,
  alunosDaTurmaStaff, lancarNota, notasDaTurma,
  criarMatricula, listarAlunosParaMatricula,
  pautaFinalTurma, lancarNotaRecurso,
  listarConfigAvaliacao, salvarConfigAvaliacao,
  lancarNotaExameDefesa, lancarNotaChamada2
} = require('../controllers/academicoController');
const { relatorioNotasTurma } = require('../controllers/relatorioNotasController');
const { justificarFalta, listarPedidosJustificacao, baixarDocumentoJustificacao, decidirJustificacao } = require('../controllers/justificacoesController');
const { fileFilter } = require('../config/uploadFilters');
const uploadJustif = require('multer')({ dest: 'uploads/', limits: { fileSize: 10 * 1024 * 1024 }, fileFilter });
const {
  uploadMaterial, uploadPlano,
  listarMateriaisProfessor, enviarMaterial, listarMateriaisRecebidos,
  enviarPlanoCurricular, listarPlanosCurriculares, professorPainelResumo,
} = require('../controllers/materiaisController');

// AUTH
// (sem /auth/register: a criação de conta é feita pela inscrição pública, que nasce INATIVA
//  e só é ativada após aprovação do colégio — registo direto ativo seria um bypass de aprovação)
router.post('/auth/login', login);
router.post('/auth/logout', logout);
router.get('/auth/perfil', authMiddleware, perfil);
router.put('/auth/perfil', authMiddleware, atualizarPerfil);
router.post('/auth/perfil/foto', authMiddleware, uploadAvatar.single('foto'), atualizarFotoPerfil);
router.put('/auth/credenciais', authMiddleware, atualizarCredenciais);

// PÚBLICO: inscrição do aluno (cria conta inativa até aprovação)
router.post(
  '/public/inscricoes',
  uploadPublicInscricao.fields([
    { name: 'bi_arquivo', maxCount: 1 },
    { name: 'historico_arquivo', maxCount: 1 },
  ]),
  inscreverAluno
);

// ALUNOS (usuário)
router.get('/alunos', authMiddleware, listarAlunos);
router.post('/alunos', authMiddleware, criarAluno);
router.put('/alunos/:id', authMiddleware, atualizarAluno);
router.delete('/alunos/:id', authMiddleware, removerAluno);

// INSCRIÇÕES (usuário)
router.get('/inscricoes/minhas', authMiddleware, minhasInscricoes);
router.post('/inscricoes', authMiddleware, criarInscricao);
router.patch('/inscricoes/:id/cancelar', authMiddleware, cancelarInscricao);

// SÉRIES (público para leitura)
router.get('/series', listarSeries);

// DOCUMENTOS (usuário)
router.post('/documentos', authMiddleware, upload.single('arquivo'), enviarDocumento);
router.get('/documentos', authMiddleware, listarMeusDocumentos);

// NOTIFICAÇÕES
router.get('/notificacoes', authMiddleware, minhasNotificacoes);
router.patch('/notificacoes/:id/lida', authMiddleware, marcarNotificacaoLida);
router.post('/notificacoes', authMiddleware, enviarNotificacao);
router.get('/mensagens/contactos', authMiddleware, listarContatosPermitidos);
router.get('/mensagens/conversa/:outroId', authMiddleware, listarConversa);

// ===== ROTAS ADMIN + COORDENADOR =====
router.get('/admin/dashboard', staffMiddleware, dashboardStats);
router.get('/admin/inscricoes', staffMiddleware, listarTodas);
router.get('/admin/inscricoes/:id', staffMiddleware, detalhesInscricao);
router.patch('/admin/inscricoes/:id/status', staffMiddleware, atualizarStatus);
router.patch('/admin/documentos/:id', staffMiddleware, atualizarDocumento);

router.post('/admin/series', adminMiddleware, criarSerie);
router.put('/admin/series/:id', adminMiddleware, atualizarSerie);
router.delete('/admin/series/:id', adminMiddleware, deletarSerie);

// ===== ROTAS SÓ ADMIN =====
router.get('/admin/usuarios', adminMiddleware, listarUsuarios);
router.post('/admin/usuarios', adminMiddleware, criarUsuario);
router.put('/admin/usuarios/:id', adminMiddleware, atualizarUsuario);
router.patch('/admin/usuarios/:id/coordenador', adminMiddleware, designarCoordenador);
router.get('/staff/usuarios', staffMiddleware, listarUsuarios);
router.get('/staff/equipa', staffMiddleware, listarEquipaCoordenador);
router.post('/admin/series/sincronizar-vagas', adminMiddleware, sincronizarVagasSeries);

// ===== LABORATÓRIO DE DADOS (admin) — JSONL / CSV / Avro / Parquet / SQL =====
const labController = require('../controllers/labController');
router.get('/admin/lab/status', adminMiddleware, labController.status);
router.post('/admin/lab/generate', adminMiddleware, labController.generate);
router.post('/admin/lab/validate', adminMiddleware, labController.validate);
router.post('/admin/lab/benchmark', adminMiddleware, labController.benchmark);
router.get('/admin/lab/jobs/:id', adminMiddleware, labController.job);
router.post('/admin/lab/jobs/:id/cancel', adminMiddleware, labController.cancel);
router.post('/admin/lab/download-link', adminMiddleware, labController.downloadLink);
// A descarga valida o seu próprio token assinado (60 s, uso único) ou, sem token, a sessão de admin.
router.get('/admin/lab/download/:out_dir/:file', labController.download);

// ===== ACADÉMICO (admin/coordenador) =====
router.get('/staff/cursos', staffMiddleware, listarCursos);
router.post('/staff/cursos', adminMiddleware, criarCurso);
router.put('/staff/cursos/:id', adminMiddleware, atualizarCurso);
router.delete('/staff/cursos/:id', adminMiddleware, removerCurso);

router.get('/staff/disciplinas', staffMiddleware, listarDisciplinas);
router.post('/staff/disciplinas', staffMiddleware, criarDisciplina);
router.put('/staff/disciplinas/:id', staffMiddleware, atualizarDisciplina);

router.get('/staff/turmas', staffMiddleware, listarTurmas);
router.post('/staff/turmas', adminMiddleware, criarTurma);
router.put('/staff/turmas/:id', adminMiddleware, atualizarTurma);
router.post('/staff/atribuir-professor', staffMiddleware, atribuirProfessor);

// ===== PORTAL DO ALUNO =====
const { minhaMatricula, minhasDisciplinasAluno, meusHorarios, minhasNotas, minhasFaltas, meuResultadoFinal } = require('../controllers/alunoPortalController');
router.get('/aluno/matricula',    authMiddleware, minhaMatricula);
router.get('/aluno/disciplinas',  authMiddleware, minhasDisciplinasAluno);
router.get('/aluno/horarios',     authMiddleware, meusHorarios);
router.get('/aluno/notas',        authMiddleware, minhasNotas);
router.get('/aluno/faltas',       authMiddleware, minhasFaltas);
router.get('/aluno/resultado-final', authMiddleware, meuResultadoFinal);

// ===== PROFESSOR =====
router.get('/professor/minhas-disciplinas', professorMiddleware, minhasDisciplinas);
router.get('/professor/painel', professorMiddleware, professorPainelResumo);
router.get('/professor/intervention-tasks', professorMiddleware, listProfessorTasks);
router.patch('/professor/intervention-tasks/:taskId/start', professorMiddleware, startProfessorTask);
router.get('/professor/materiais', professorMiddleware, listarMateriaisProfessor);
router.post('/professor/materiais', professorMiddleware, uploadMaterial.single('arquivo'), enviarMaterial);
router.get('/materiais/recebidos', authMiddleware, listarMateriaisRecebidos);
router.get('/planos-curriculares', authMiddleware, listarPlanosCurriculares);
router.post('/staff/plano-curricular', staffMiddleware, uploadPlano.single('arquivo'), enviarPlanoCurricular);
router.get('/professor/alunos/:turma_id', professorMiddleware, alunosDaTurma);
router.post('/professor/faltas', professorMiddleware, lancarFalta);

router.post('/staff/notas', notasAccessMiddleware, lancarNota);
router.get('/staff/turmas/:turma_id/notas/:disciplina_id', notasAccessMiddleware, notasDaTurma);
router.get('/staff/turmas/:turma_id/pauta', notasAccessMiddleware, pautaFinalTurma);
router.post('/staff/notas-recurso', staffMiddleware, lancarNotaRecurso);
router.get('/staff/config-avaliacao', staffMiddleware, listarConfigAvaliacao);
router.put('/staff/config-avaliacao', adminMiddleware, salvarConfigAvaliacao);
router.post('/staff/notas-exame-defesa', staffMiddleware, lancarNotaExameDefesa);
router.post('/staff/notas-chamada2', staffMiddleware, lancarNotaChamada2);
router.post('/professor/notas', notasAccessMiddleware, lancarNota);
router.get('/professor/turmas/:turma_id/notas/:disciplina_id', notasAccessMiddleware, notasDaTurma);
router.get('/professor/turmas/:turma_id/pauta', notasAccessMiddleware, pautaFinalTurma);
router.get('/staff/turmas/:turma_id/disciplinas', notasAccessMiddleware, listarDisciplinasDaTurma);
router.get('/professor/turmas/:turma_id/disciplinas', notasAccessMiddleware, listarDisciplinasDaTurma);
router.get('/staff/turmas/:turma_id/relatorio-notas', notasAccessMiddleware, relatorioNotasTurma);
router.get('/professor/turmas/:turma_id/relatorio-notas', notasAccessMiddleware, relatorioNotasTurma);
// ===== GESTÃO DO ANO LECTIVO: calendário, fecho de pautas, histórico de notas, transição =====
const gestao = require('../controllers/gestaoController');
router.get('/staff/calendario', notasAccessMiddleware, gestao.obterCalendario);
router.get('/professor/calendario', notasAccessMiddleware, gestao.obterCalendario);
router.put('/admin/calendario', adminMiddleware, gestao.guardarCalendario);
router.get('/staff/turmas/:turma_id/pauta-estado', notasAccessMiddleware, gestao.estadoPautaTurma);
router.get('/professor/turmas/:turma_id/pauta-estado', notasAccessMiddleware, gestao.estadoPautaTurma);
router.post('/staff/turmas/:turma_id/pauta-fecho', staffMiddleware, gestao.fecharOuReabrirPauta);
router.get('/admin/pautas-estado', adminMiddleware, gestao.estadoPautasAno);
router.get('/staff/turmas/:turma_id/notas/:disciplina_id/historico', notasAccessMiddleware, gestao.historicoNotas);
router.get('/professor/turmas/:turma_id/notas/:disciplina_id/historico', notasAccessMiddleware, gestao.historicoNotas);
router.get('/admin/transicao', adminMiddleware, gestao.previsualizarTransicao);
router.post('/admin/transicao', adminMiddleware, gestao.confirmarTransicao);

// ===== HORÁRIOS ACADÉMICOS (admin/coordenador) =====
router.get('/staff/horarios', staffMiddleware, listarTodosHorarios);
router.get('/staff/horarios/:turma_id', staffMiddleware, listarHorariosTurma);
router.post('/staff/horarios', staffMiddleware, criarHorario);
router.delete('/staff/horarios/:id', staffMiddleware, removerHorario);
router.get('/staff/turmas/:id/alunos', staffMiddleware, alunosDaTurmaStaff);
router.get('/staff/alunos-para-matricula', staffMiddleware, listarAlunosParaMatricula);
router.post('/staff/matriculas', staffMiddleware, criarMatricula);

// ===== JUSTIFICAÇÃO DE FALTAS =====
router.post('/aluno/faltas/justificar', authMiddleware, uploadJustif.single('documento'), justificarFalta);
router.get('/professor/justificacoes', professorMiddleware, listarPedidosJustificacao);
router.get('/professor/justificacoes/:id/documento', professorMiddleware, baixarDocumentoJustificacao);
router.patch('/professor/justificacoes/:id', professorMiddleware, decidirJustificacao);

// ===== GATEWAY ANALÍTICO (somente administrador; ligação MySQL read-only) =====
const analyticsRoutes = require('./analyticsRoutes');
router.use('/admin/analytics', adminMiddleware, analyticsRoutes);

module.exports = router;
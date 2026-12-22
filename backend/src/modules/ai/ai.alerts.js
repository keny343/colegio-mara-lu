/**
 * Alertas de apoio à decisão (com confirmação humana).
 *
 * 1. `preview` prepara, para cada professor e coordenador, os avisos que fazem
 *    sentido agora: alunos com negativas nas suas turmas e notas em falta em
 *    períodos que a turma já ultrapassou.
 * 2. O administrador vê a lista e confirma; só então `send` grava as
 *    notificações (as mesmas do sino do sistema).
 *
 * As listas vêm das mesmas funções que respondem no ecrã (alunos_em_risco usa
 * as permissões de cada destinatário), por isso ninguém recebe dados fora do
 * seu âmbito. Um aviso igual enviado nos últimos 7 dias não se repete.
 */
const db = require('../../config/database');
const aiTools = require('./ai.tools');
const institutional = require('./ai.metrics.institutional');

const TIPO = 'alerta';
const DEDUP_DAYS = 7;
const MAX_MESSAGE = 900;

const fmt = (v) => Number(v).toLocaleString('pt-PT', { maximumFractionDigits: 1 });

function clip(text) {
  return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE - 1)}…` : text;
}

function riskMessage(result) {
  const turmas = (result.turmas || []).filter((t) => t.alunos_com_negativas > 0);
  if (!turmas.length) return null;
  const partes = turmas.map((t) => {
    const nomes = t.lista.slice(0, 4)
      .map((a) => `${a.aluno} (${a.negativas.map((n) => `${n.disciplina} ${fmt(n.media)}`).join(', ')})`)
      .join('; ');
    const mais = t.alunos_com_negativas > 4 ? `; e mais ${t.alunos_com_negativas - 4}` : '';
    return `${t.turma}: ${t.alunos_com_negativas} de ${t.alunos_total} aluno(s) com negativas — ${nomes}${mais}.`;
  });
  const total = turmas.reduce((s, t) => s + t.alunos_com_negativas, 0);
  return {
    titulo: `${total} aluno(s) com negativas nas suas turmas`,
    mensagem: clip(`Neste momento (o ano ainda não terminou): ${partes.join(' ')} Pergunte ao Assistente IA «quais alunos estão em risco?» para o detalhe.`),
  };
}

function missingMessage(linhas) {
  const emFalta = linhas.filter((l) => l.em_falta > 0);
  if (!emFalta.length) return null;
  const partes = emFalta.map((l) => `${l.disciplina}, ${l.turma} (${l.periodos_em_falta}: ${l.em_falta} nota(s))`);
  return {
    titulo: 'Notas por lançar',
    mensagem: clip(`Há notas por lançar em períodos que a turma já ultrapassou: ${partes.join('; ')}. Lance-as em «Lançar notas».`),
  };
}

async function loadRecipients() {
  const [rows] = await db.query(
    `SELECT id, nome, role, curso_coordenado, nivel_coordenado
     FROM usuarios
     WHERE ativo = 1 AND (role IN ('professor', 'coordenador'))
     ORDER BY role, nome`
  );
  return rows;
}

async function preview() {
  const [lancRows] = await db.query(institutional.SQL_LANCAMENTOS);
  const lancamentos = institutional.calcularLancamentos(lancRows);
  const recipients = await loadRecipients();
  const alerts = [];

  for (const user of recipients) {
    const actor = {
      id: user.id,
      role: user.role,
      curso_coordenado: user.curso_coordenado,
      nivel_coordenado: user.nivel_coordenado,
    };
    // Alunos em risco, com as permissões do próprio destinatário.
    const risco = await aiTools.alunosEmRisco(actor);
    if (!risco.erro) {
      const msg = riskMessage(risco);
      if (msg) alerts.push({ usuario_id: user.id, destinatario: user.nome, perfil: user.role, tipo: 'risco', ...msg });
    }
    // Notas em falta: só as do professor (o coordenador vê-as no BI/assistente).
    if (user.role === 'professor') {
      const msg = missingMessage(lancamentos.filter((l) => Number(l.professor_id) === Number(user.id)));
      if (msg) alerts.push({ usuario_id: user.id, destinatario: user.nome, perfil: user.role, tipo: 'notas', ...msg });
    }
  }

  // Avisos iguais enviados nos últimos dias não se repetem.
  if (alerts.length) {
    const [recent] = await db.query(
      `SELECT usuario_id, titulo, mensagem FROM notificacoes
       WHERE tipo = ? AND criado_em >= (NOW() - INTERVAL ${DEDUP_DAYS} DAY)`,
      [TIPO]
    );
    const seen = new Set(recent.map((r) => `${r.usuario_id}|${r.titulo}|${r.mensagem}`));
    for (const a of alerts) a.repetido = seen.has(`${a.usuario_id}|${a.titulo}|${a.mensagem}`);
  }

  return {
    geradoEm: new Date().toISOString(),
    total: alerts.length,
    novos: alerts.filter((a) => !a.repetido).length,
    alertas: alerts,
  };
}

async function send(adminUser) {
  const plan = await preview();
  const toSend = plan.alertas.filter((a) => !a.repetido);
  if (toSend.length) {
    const values = toSend.map((a) => [a.usuario_id, adminUser.id, a.titulo, a.mensagem, TIPO]);
    await db.query('INSERT INTO notificacoes (usuario_id, remetente_id, titulo, mensagem, tipo) VALUES ?', [values]);
  }
  console.log(`[AI alerts] ${toSend.length} alerta(s) enviados por ${adminUser.id}; ${plan.total - toSend.length} repetidos ignorados.`);
  return { enviados: toSend.length, ignorados: plan.total - toSend.length };
}

module.exports = { preview, send, riskMessage, missingMessage, TIPO, DEDUP_DAYS };

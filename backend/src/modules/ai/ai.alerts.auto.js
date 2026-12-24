/**
 * Monitorização automática (apoio à decisão).
 *
 * De `BI_ALERTAS_AUTO_DIAS` em `BI_ALERTAS_AUTO_DIAS` dias (7 por omissão; 0
 * desliga), o servidor calcula o painel da direcção e avisa os
 * administradores, pelo sino de notificações, dos indicadores que estão a
 * vermelho face às metas — assinalando os que passaram a vermelho desde a
 * verificação anterior — e dos alertas para professores que estão à espera de
 * confirmação.
 *
 * Não envia nada a professores nem coordenadores: esses alertas continuam a
 * precisar da confirmação de um administrador (ai.alerts). A data da última
 * verificação fica na base de dados, por isso um reinício do servidor (Render
 * adormece) não repete nem salta verificações.
 */
const db = require('../../config/database');
const analyticsDb = require('../../config/analyticsDatabase');
const aiMetrics = require('./ai.metrics');
const decision = require('./ai.decision');
const alerts = require('./ai.alerts');

const TIPO = 'monitorizacao';
const VERIFICAR_CADA_MS = 60 * 60 * 1000; // de hora a hora vê se já passou o intervalo
const ATRASO_INICIAL_MS = 2 * 60 * 1000;

function intervaloDias() {
  const v = Number(process.env.BI_ALERTAS_AUTO_DIAS ?? 7);
  return Number.isFinite(v) && v >= 0 ? v : 7;
}

async function ensureSchema() {
  await db.query(`CREATE TABLE IF NOT EXISTS bi_alertas_auto (
    id INT AUTO_INCREMENT PRIMARY KEY,
    executado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    vermelhos TEXT,
    notificados INT DEFAULT 0
  )`);
}

async function ultimaExecucao() {
  // A diferença é calculada na base de dados, para não depender do fuso do servidor.
  const [rows] = await db.query('SELECT executado_em, vermelhos, TIMESTAMPDIFF(SECOND, executado_em, NOW()) AS segundos FROM bi_alertas_auto ORDER BY id DESC LIMIT 1');
  if (!rows.length) return null;
  let anteriores = [];
  try { anteriores = JSON.parse(rows[0].vermelhos || '[]'); } catch { anteriores = []; }
  return { executadoEm: new Date(rows[0].executado_em), segundos: Number(rows[0].segundos), vermelhos: anteriores };
}

const fmt = (v) => (typeof v === 'number' ? v.toLocaleString('pt-PT', { maximumFractionDigits: 1 }) : String(v));

/** Texto da notificação (função pura, para testes). */
function montarMensagem(vermelhos, anteriores, alertasPendentes) {
  if (!vermelhos.length && !alertasPendentes) return null;
  const novos = vermelhos.filter((c) => !anteriores.includes(c.key));
  const partes = [];
  if (vermelhos.length) {
    partes.push(`Indicadores a vermelho: ${vermelhos.map((c) => `${c.label} ${fmt(c.value)}${c.meta ? ` (${c.meta})` : ''}${anteriores.length && novos.includes(c) ? ' — novo' : ''}`).join('; ')}.`);
  } else {
    partes.push('Nenhum indicador a vermelho.');
  }
  if (alertasPendentes) {
    partes.push(`Há ${alertasPendentes} alerta(s) para professores e coordenadores à espera da sua confirmação: no Dashboard, painel da direcção, carregue em «Preparar alertas para professores e coordenadores».`);
  }
  partes.push('O detalhe está no painel da direcção, no Dashboard.');
  const titulo = vermelhos.length
    ? `Monitorização: ${vermelhos.length} indicador(es) a vermelho${novos.length && anteriores.length ? ` (${novos.length} novo(s))` : ''}`
    : 'Monitorização: alertas por confirmar';
  return { titulo, mensagem: partes.join(' ').slice(0, 900), novos: novos.length };
}

/**
 * Faz a verificação se já passou o intervalo (ou se `forcar`).
 * Devolve { executado, motivo?, vermelhos?, notificados? }.
 */
async function verificar({ forcar = false } = {}) {
  const dias = intervaloDias();
  if (!forcar && dias === 0) return { executado: false, motivo: 'desligado' };
  if (!analyticsDb.isConfigured()) return { executado: false, motivo: 'sem base analítica' };
  await ensureSchema();

  const ultima = await ultimaExecucao();
  if (!forcar && ultima && ultima.segundos < dias * 24 * 60 * 60) {
    return { executado: false, motivo: 'ainda não passou o intervalo' };
  }

  const metas = await decision.obterMetas();
  const painel = await aiMetrics.runMetric('painel_direccao', 'painel da direcção', { filtros: decision.lerFiltros({}), metas });
  const vermelhos = (painel.cards || []).filter((c) => c.estado === 'vermelho');
  let pendentes = 0;
  try {
    pendentes = (await alerts.preview()).novos;
  } catch (error) {
    console.error('[AI auto] Pré-visualização de alertas falhou:', error.code || error.message);
  }

  const msg = montarMensagem(vermelhos, ultima ? ultima.vermelhos : [], pendentes);
  let notificados = 0;
  if (msg) {
    const [admins] = await db.query("SELECT id FROM usuarios WHERE role = 'admin' AND ativo = 1");
    if (admins.length) {
      await db.query(
        'INSERT INTO notificacoes (usuario_id, remetente_id, titulo, mensagem, tipo) VALUES ?',
        [admins.map((a) => [a.id, null, msg.titulo, msg.mensagem, TIPO])]
      );
      notificados = admins.length;
    }
  }
  await db.query('INSERT INTO bi_alertas_auto (vermelhos, notificados) VALUES (?, ?)', [
    JSON.stringify(vermelhos.map((c) => c.key)),
    notificados,
  ]);
  console.log(`[AI auto] Monitorização: ${vermelhos.length} a vermelho, ${pendentes} alerta(s) por confirmar, ${notificados} administrador(es) avisados.`);
  return { executado: true, vermelhos: vermelhos.map((c) => c.label), alertasPendentes: pendentes, notificados };
}

let timer = null;

/** Arranca a verificação periódica (chamado no arranque do servidor). */
function iniciar() {
  if (timer || process.env.NODE_ENV === 'test' || intervaloDias() === 0) return;
  const correr = () => verificar().catch((error) => console.error('[AI auto] Monitorização falhou:', error.code || error.message));
  setTimeout(correr, ATRASO_INICIAL_MS).unref();
  timer = setInterval(correr, VERIFICAR_CADA_MS);
  timer.unref();
}

async function estado() {
  const dias = intervaloDias();
  let ultima = null;
  try {
    await ensureSchema();
    ultima = await ultimaExecucao();
  } catch {
    ultima = null;
  }
  return {
    activo: dias > 0,
    intervaloDias: dias,
    ultimaVerificacao: ultima ? new Date(Date.now() - ultima.segundos * 1000).toISOString() : null,
    proximaVerificacao: dias > 0 && ultima ? new Date(Date.now() + (dias * 86400 - ultima.segundos) * 1000).toISOString() : null,
  };
}

module.exports = { verificar, iniciar, estado, montarMensagem, intervaloDias, TIPO };

/**
 * Regras puras da gestão do ano lectivo: calendário escolar, fecho de pautas,
 * histórico de notas e transição de ano. Sem acesso à base de dados.
 */

/** Trimestre 4 = pauta final (recurso, exame nacional, defesa e 2.ª chamada). */
const TRIMESTRE_FINAL = 4;
const TRIMESTRES_PAUTA = [1, 2, 3, TRIMESTRE_FINAL];
const NOME_TRIMESTRE = { 1: '1.º trimestre', 2: '2.º trimestre', 3: '3.º trimestre', 4: 'pauta final' };
/** Nome da pauta com artigo, para frases: «a pauta do 1.º trimestre», «a pauta final». */
const PAUTA_DE = { 1: 'a pauta do 1.º trimestre', 2: 'a pauta do 2.º trimestre', 3: 'a pauta do 3.º trimestre', 4: 'a pauta final' };
const maiuscula = (texto) => `${texto.charAt(0).toUpperCase()}${texto.slice(1)}`;

const PERIODOS_POR_TRIMESTRE = { 1: ['1PP', '1PT'], 2: ['2PP', '2PT'], 3: ['3PP', '3PT'] };
const PERIODOS_FINAIS = ['REC', 'EXN', 'DEF', 'CH2'];

/** Trimestre a que pertence um período de nota (REC, EXN, DEF e CH2 → pauta final). */
function trimestreDoPeriodo(periodo) {
  const p = String(periodo || '').toUpperCase();
  if (PERIODOS_FINAIS.includes(p)) return TRIMESTRE_FINAL;
  const n = Number(p.charAt(0));
  return n >= 1 && n <= 3 ? n : null;
}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const dataValida = (s) => typeof s === 'string' && DATA_ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Converte uma data (Date ou texto) em 'AAAA-MM-DD'. */
function isoData(valor) {
  if (valor == null || valor === '') return null;
  if (valor instanceof Date) {
    // A ligação à base de dados usa UTC (timezone '+00:00'): um DATE chega como meia-noite UTC.
    if (Number.isNaN(valor.getTime())) return null;
    return valor.toISOString().slice(0, 10);
  }
  const s = String(valor).slice(0, 10);
  return dataValida(s) ? s : null;
}

/**
 * Valida o calendário de um ano lectivo: 3 trimestres, cada um com início antes do fim,
 * por ordem e sem sobreposição. O prazo de lançamento de notas é opcional e não pode
 * ser anterior ao início do trimestre.
 * @returns {{ ok: true, trimestres: Array } | { ok: false, message: string }}
 */
function validarCalendario(anoLetivo, trimestres) {
  const ano = Number(anoLetivo);
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return { ok: false, message: 'Ano lectivo inválido.' };
  }
  if (!Array.isArray(trimestres) || trimestres.length !== 3) {
    return { ok: false, message: 'Indique as datas dos 3 trimestres.' };
  }
  const lista = [...trimestres]
    .map((t) => ({
      trimestre: Number(t.trimestre),
      data_inicio: t.data_inicio ? String(t.data_inicio).slice(0, 10) : '',
      data_fim: t.data_fim ? String(t.data_fim).slice(0, 10) : '',
      prazo_notas: t.prazo_notas ? String(t.prazo_notas).slice(0, 10) : null,
    }))
    .sort((a, b) => a.trimestre - b.trimestre);
  if (lista.map((t) => t.trimestre).join(',') !== '1,2,3') {
    return { ok: false, message: 'Os trimestres têm de ser o 1.º, o 2.º e o 3.º.' };
  }
  for (const t of lista) {
    const nome = NOME_TRIMESTRE[t.trimestre];
    if (!dataValida(t.data_inicio) || !dataValida(t.data_fim)) {
      return { ok: false, message: `Indique datas válidas de início e fim do ${nome}.` };
    }
    if (t.data_inicio >= t.data_fim) {
      return { ok: false, message: `No ${nome}, o início tem de ser antes do fim.` };
    }
    if (t.prazo_notas != null) {
      if (!dataValida(t.prazo_notas)) return { ok: false, message: `Prazo de notas inválido no ${nome}.` };
      if (t.prazo_notas < t.data_inicio) {
        return { ok: false, message: `No ${nome}, o prazo de notas não pode ser antes do início do trimestre.` };
      }
    }
  }
  for (let i = 1; i < lista.length; i += 1) {
    if (lista[i].data_inicio <= lista[i - 1].data_fim) {
      return { ok: false, message: `O ${NOME_TRIMESTRE[lista[i].trimestre]} tem de começar depois do fim do ${NOME_TRIMESTRE[lista[i - 1].trimestre]}.` };
    }
  }
  return { ok: true, trimestres: lista.map((t) => ({ ...t, ano_letivo: ano })) };
}

/** Trimestre em que cai uma data, segundo o calendário (null se cair nas férias ou fora do ano). */
function trimestreDaData(calendario, data) {
  const d = isoData(data);
  if (!d || !Array.isArray(calendario)) return null;
  const t = calendario.find((c) => isoData(c.data_inicio) <= d && d <= isoData(c.data_fim));
  return t ? Number(t.trimestre) : null;
}

/** Estado do calendário numa data: trimestre a decorrer e se o prazo de notas já passou. */
function situacaoCalendario(calendario, hoje) {
  const d = isoData(hoje);
  const actual = trimestreDaData(calendario, d);
  return (calendario || []).map((c) => {
    const prazo = isoData(c.prazo_notas);
    return {
      trimestre: Number(c.trimestre),
      data_inicio: isoData(c.data_inicio),
      data_fim: isoData(c.data_fim),
      prazo_notas: prazo,
      a_decorrer: actual === Number(c.trimestre),
      prazo_terminado: !!(prazo && d && d > prazo),
    };
  });
}

/**
 * Estado das pautas a partir dos eventos de fecho/reabertura: vale o evento mais recente
 * de cada (turma, trimestre).
 * @param {Array<{turma_id, trimestre, accao, motivo, usuario_nome, criado_em, id}>} eventos
 * @returns {Map<string, object>} chave `${turma_id}-${trimestre}`
 */
function estadoPautas(eventos = []) {
  const ordenados = [...eventos].sort((a, b) => {
    const ta = new Date(a.criado_em).getTime() || 0;
    const tb = new Date(b.criado_em).getTime() || 0;
    return ta - tb || Number(a.id || 0) - Number(b.id || 0);
  });
  const mapa = new Map();
  for (const e of ordenados) {
    const chave = `${Number(e.turma_id)}-${Number(e.trimestre)}`;
    const anterior = mapa.get(chave) || { reaberturas: 0 };
    mapa.set(chave, {
      turma_id: Number(e.turma_id),
      trimestre: Number(e.trimestre),
      fechada: e.accao === 'fechar',
      ultima_accao: e.accao,
      ultimo_motivo: e.motivo || null,
      ultimo_por: e.usuario_nome || null,
      ultimo_em: e.criado_em || null,
      reaberturas: anterior.reaberturas + (e.accao === 'reabrir' ? 1 : 0),
    });
  }
  return mapa;
}

/**
 * Um período fica bloqueado se a pauta do seu trimestre ou a pauta final estiverem fechadas.
 * @returns {{ bloqueado: boolean, trimestre?: number }}
 */
function periodoBloqueado(estado, turmaId, periodo) {
  const trimestre = trimestreDoPeriodo(periodo);
  if (!trimestre) return { bloqueado: false };
  const doTrim = estado.get(`${Number(turmaId)}-${trimestre}`);
  if (doTrim && doTrim.fechada) return { bloqueado: true, trimestre };
  const final = estado.get(`${Number(turmaId)}-${TRIMESTRE_FINAL}`);
  if (final && final.fechada) return { bloqueado: true, trimestre: TRIMESTRE_FINAL };
  return { bloqueado: false };
}

const MOTIVO_MIN = 5;
const MOTIVO_MAX = 500;

/** O motivo de uma alteração de nota é obrigatório, com pelo menos 5 caracteres. */
function validarMotivo(motivo) {
  const texto = String(motivo || '').trim().replace(/\s+/g, ' ');
  if (texto.length < MOTIVO_MIN) return { ok: false, message: `Indique o motivo (pelo menos ${MOTIVO_MIN} caracteres).` };
  return { ok: true, value: texto.slice(0, MOTIVO_MAX) };
}

/** Compara duas notas como números (null = sem nota). */
function mesmaNota(a, b) {
  if (a == null || b == null) return a == null && b == null;
  return Math.abs(Number(a) - Number(b)) < 1e-9;
}

/** Notas em falta num trimestre: alunos × disciplinas × 2 provas, menos as lançadas. */
function notasEmFalta({ alunos = 0, disciplinas = 0, lancadas = 0 }) {
  return Math.max(0, Number(alunos) * Number(disciplinas) * 2 - Number(lancadas));
}

/**
 * Proposta de transição de um aluno para o ano seguinte.
 *   transita      → classe seguinte, mesma área/curso
 *   repete        → mesma classe
 *   conclui       → terminou a última classe do curso (não há nova matrícula)
 *   escolher_curso→ terminou a 9.ª: a 10.ª exige escolher o curso (matrícula manual)
 *   pendente      → recurso por lançar ou notas incompletas
 * @param {object} p
 * @param {string} p.categoria  'transita' | 'nao_transita' | 'recurso' | 'incompleto'
 * @param {{serie_classe, curso_id, turno}} p.turma  turma de origem
 * @param {number} p.ultimaClasse  última classe do curso da turma
 * @param {Array<{id, nome, serie_classe, curso_id, turno, alunos}>} p.turmasDestino  turmas do ano seguinte
 */
function propostaTransicao({ categoria, turma, ultimaClasse, turmasDestino = [] }) {
  const classe = Number(turma.serie_classe);
  if (categoria === 'recurso') return { accao: 'pendente', motivo: 'Recurso por lançar.' };
  if (categoria !== 'transita' && categoria !== 'nao_transita') {
    return { accao: 'pendente', motivo: 'Notas incompletas.' };
  }
  let accao;
  let classeDestino;
  if (categoria === 'nao_transita') {
    accao = 'repete';
    classeDestino = classe;
  } else if (turma.curso_id != null && classe >= Number(ultimaClasse || classe)) {
    return { accao: 'conclui', motivo: 'Concluiu a última classe do curso.' };
  } else if (turma.curso_id == null && classe === 9) {
    return { accao: 'escolher_curso', motivo: 'Concluiu a 9.ª classe: a 10.ª exige escolher o curso.' };
  } else if (turma.curso_id == null && classe >= 12) {
    return { accao: 'conclui', motivo: 'Concluiu a última classe.' };
  } else {
    accao = 'transita';
    classeDestino = classe + 1;
  }
  const mesmaArea = (t) => (turma.curso_id == null ? t.curso_id == null : Number(t.curso_id) === Number(turma.curso_id));
  const candidatas = turmasDestino
    .filter((t) => Number(t.serie_classe) === classeDestino && mesmaArea(t))
    .sort((a, b) => {
      const turnoA = a.turno === turma.turno ? 0 : 1;
      const turnoB = b.turno === turma.turno ? 0 : 1;
      return turnoA - turnoB || Number(a.alunos || 0) - Number(b.alunos || 0) || String(a.nome).localeCompare(String(b.nome));
    });
  return {
    accao,
    classe_destino: classeDestino,
    turma_destino_id: candidatas.length ? Number(candidatas[0].id) : null,
    turmas_possiveis: candidatas.map((t) => Number(t.id)),
    motivo: candidatas.length ? null : `Não há turma da ${classeDestino}.ª classe no ano seguinte.`,
  };
}

module.exports = {
  TRIMESTRE_FINAL,
  TRIMESTRES_PAUTA,
  NOME_TRIMESTRE,
  PAUTA_DE,
  maiuscula,
  PERIODOS_POR_TRIMESTRE,
  PERIODOS_FINAIS,
  trimestreDoPeriodo,
  isoData,
  validarCalendario,
  trimestreDaData,
  situacaoCalendario,
  estadoPautas,
  periodoBloqueado,
  validarMotivo,
  mesmaNota,
  notasEmFalta,
  propostaTransicao,
};

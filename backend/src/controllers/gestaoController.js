/**
 * Gestão do ano lectivo: calendário escolar, fecho de pautas, histórico de notas
 * e transição de ano.
 */
const db = require('../config/database');
const { ensureGestaoSchema } = require('../utils/ensureGestaoSchema');
const { ensureConfigAvaliacaoSchema } = require('../utils/ensureConfigAvaliacaoSchema');
const { ensureDisciplinaChaveSchema } = require('../utils/ensureDisciplinaSchema');
const { calcularPautaFinal, categoriaResultado } = require('../utils/pautaFinal');
const {
  PERIODOS_VALIDOS,
  podeAcederNotas,
  podeAlterarNotasComoCoordenador,
  coordenadorPodeGerirTurma,
} = require('../utils/academicoRules');
const {
  TRIMESTRE_FINAL, TRIMESTRES_PAUTA, NOME_TRIMESTRE, PAUTA_DE, maiuscula,
  validarCalendario, situacaoCalendario, estadoPautas, validarMotivo, notasEmFalta,
  propostaTransicao,
} = require('../utils/gestaoRules');

const hojeIso = () => new Date().toISOString().slice(0, 10);
const erroInterno = (res) => res.status(500).json({ message: 'Erro interno do servidor.' });

async function turmaPorId(turmaId) {
  const [[turma]] = await db.query(
    `SELECT t.id, t.nome, t.serie_classe, t.curso_id, t.ano_letivo, t.turno, t.ativo, c.nome AS curso_nome
       FROM turmas t LEFT JOIN cursos c ON c.id = t.curso_id WHERE t.id = ? LIMIT 1`,
    [turmaId]
  );
  return turma || null;
}

async function professorDaTurma(userId, turmaId, disciplinaId = null) {
  const [rows] = await db.query(
    `SELECT id FROM turma_professores WHERE professor_id = ? AND turma_id = ? ${disciplinaId ? 'AND disciplina_id = ?' : ''} LIMIT 1`,
    disciplinaId ? [userId, turmaId, disciplinaId] : [userId, turmaId]
  );
  return rows.length > 0;
}

const geriveisPelo = (user, turma) => user.role === 'admin'
  || (podeAlterarNotasComoCoordenador(user) && coordenadorPodeGerirTurma(user, turma));

/** Pode ver a turma no contexto das notas: admin, coordenador do âmbito ou professor da turma. */
async function podeVerTurma(user, turma, disciplinaId = null) {
  if (!podeAcederNotas(user)) return false;
  if (geriveisPelo(user, turma)) return true;
  return professorDaTurma(user.id, turma.id, disciplinaId);
}

/**
 * Ano lectivo em curso: o que tem mais matrículas activas (as turmas do ano seguinte
 * podem já existir antes da transição). Sem matrículas, o ano mais recente das turmas.
 */
async function anoLetivoPorOmissao() {
  const [porMatriculas] = await db.query(
    `SELECT t.ano_letivo AS ano, COUNT(*) AS total FROM matriculas m
       INNER JOIN turmas t ON t.id = m.turma_id AND t.ativo = 1
      WHERE m.status = 'ativa' GROUP BY t.ano_letivo ORDER BY total DESC, t.ano_letivo DESC LIMIT 1`
  );
  if (porMatriculas.length) return Number(porMatriculas[0].ano);
  const [[r]] = await db.query('SELECT MAX(ano_letivo) AS ano FROM turmas WHERE ativo = 1');
  return Number(r && r.ano) || new Date().getFullYear();
}

async function anosDisponiveis() {
  const [rows] = await db.query('SELECT DISTINCT ano_letivo FROM turmas ORDER BY ano_letivo DESC');
  return rows.map((r) => Number(r.ano_letivo)).filter(Boolean);
}

async function lerCalendario(ano) {
  await ensureGestaoSchema();
  const [rows] = await db.query(
    `SELECT trimestre, DATE_FORMAT(data_inicio, '%Y-%m-%d') AS data_inicio,
            DATE_FORMAT(data_fim, '%Y-%m-%d') AS data_fim,
            DATE_FORMAT(prazo_notas, '%Y-%m-%d') AS prazo_notas
       FROM calendario_escolar WHERE ano_letivo = ? ORDER BY trimestre`,
    [ano]
  );
  return rows;
}

// ===== CALENDÁRIO ESCOLAR =====

const obterCalendario = async (req, res) => {
  try {
    const ano = Number(req.query.ano_letivo) || await anoLetivoPorOmissao();
    const rows = await lerCalendario(ano);
    return res.json({
      ano_letivo: ano,
      definido: rows.length === 3,
      hoje: hojeIso(),
      trimestres: situacaoCalendario(rows, hojeIso()),
      anos: await anosDisponiveis(),
    });
  } catch (err) {
    return erroInterno(res);
  }
};

const guardarCalendario = async (req, res) => {
  try {
    await ensureGestaoSchema();
    const v = validarCalendario(req.body && req.body.ano_letivo, req.body && req.body.trimestres);
    if (!v.ok) return res.status(400).json({ message: v.message });
    for (const t of v.trimestres) {
      await db.query(
        `INSERT INTO calendario_escolar (ano_letivo, trimestre, data_inicio, data_fim, prazo_notas, atualizado_por)
         VALUES (?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE data_inicio = VALUES(data_inicio), data_fim = VALUES(data_fim),
           prazo_notas = VALUES(prazo_notas), atualizado_por = VALUES(atualizado_por)`,
        [t.ano_letivo, t.trimestre, t.data_inicio, t.data_fim, t.prazo_notas, req.user.id]
      );
    }
    const rows = await lerCalendario(v.trimestres[0].ano_letivo);
    return res.json({
      message: 'Calendário escolar guardado.',
      ano_letivo: v.trimestres[0].ano_letivo,
      definido: true,
      hoje: hojeIso(),
      trimestres: situacaoCalendario(rows, hojeIso()),
    });
  } catch (err) {
    return erroInterno(res);
  }
};

// ===== FECHO DE PAUTAS =====

/** Notas em falta por trimestre (1–3; 4 = soma dos três) de uma lista de turmas. */
async function notasEmFaltaPorTurma(turmaIds) {
  const resultado = new Map();
  if (!turmaIds.length) return resultado;
  const [[alunos], [disciplinas], [lancadas]] = await Promise.all([
    db.query(
      `SELECT turma_id, COUNT(*) AS total FROM matriculas
        WHERE turma_id IN (?) AND status IN ('ativa', 'concluida') GROUP BY turma_id`,
      [turmaIds]
    ),
    db.query(
      'SELECT turma_id, COUNT(DISTINCT disciplina_id) AS total FROM turma_professores WHERE turma_id IN (?) GROUP BY turma_id',
      [turmaIds]
    ),
    db.query(
      `SELECT m.turma_id, LEFT(n.periodo, 1) AS trimestre, COUNT(*) AS total
         FROM notas n
         INNER JOIN matriculas m ON m.id = n.matricula_id AND m.status IN ('ativa', 'concluida')
        WHERE m.turma_id IN (?) AND n.periodo IN (?)
          AND EXISTS (SELECT 1 FROM turma_professores tp WHERE tp.turma_id = m.turma_id AND tp.disciplina_id = n.disciplina_id)
        GROUP BY m.turma_id, LEFT(n.periodo, 1)`,
      [turmaIds, PERIODOS_VALIDOS]
    ),
  ]);
  const total = (rows, id, extra = () => true) => Number((rows.find((r) => Number(r.turma_id) === Number(id) && extra(r)) || {}).total || 0);
  for (const id of turmaIds) {
    const nAlunos = total(alunos, id);
    const nDisc = total(disciplinas, id);
    const porTrim = {};
    for (const t of [1, 2, 3]) {
      porTrim[t] = notasEmFalta({ alunos: nAlunos, disciplinas: nDisc, lancadas: total(lancadas, id, (r) => Number(r.trimestre) === t) });
    }
    porTrim[TRIMESTRE_FINAL] = porTrim[1] + porTrim[2] + porTrim[3];
    resultado.set(Number(id), { porTrim });
  }
  return resultado;
}

async function eventosDasTurmas(turmaIds) {
  await ensureGestaoSchema();
  if (!turmaIds.length) return [];
  const [eventos] = await db.query(
    `SELECT e.id, e.turma_id, e.trimestre, e.accao, e.motivo, e.criado_em, u.nome AS usuario_nome
       FROM pauta_eventos e LEFT JOIN usuarios u ON u.id = e.usuario_id
      WHERE e.turma_id IN (?) ORDER BY e.criado_em, e.id`,
    [turmaIds]
  );
  return eventos;
}

function linhasEstado(turmaId, estado, faltas, calendario) {
  const cal = situacaoCalendario(calendario, hojeIso());
  return TRIMESTRES_PAUTA.map((t) => {
    const e = estado.get(`${turmaId}-${t}`) || {};
    const c = cal.find((x) => x.trimestre === t) || null;
    return {
      trimestre: t,
      nome: NOME_TRIMESTRE[t],
      fechada: !!e.fechada,
      ultima_accao: e.ultima_accao || null,
      ultimo_motivo: e.ultimo_motivo || null,
      ultimo_por: e.ultimo_por || null,
      ultimo_em: e.ultimo_em || null,
      reaberturas: e.reaberturas || 0,
      notas_em_falta: faltas ? faltas.porTrim[t] : null,
      prazo_notas: c ? c.prazo_notas : null,
      prazo_terminado: c ? c.prazo_terminado : false,
    };
  });
}

const estadoPautaTurma = async (req, res) => {
  try {
    const turma = await turmaPorId(req.params.turma_id);
    if (!turma) return res.status(404).json({ message: 'Turma não encontrada.' });
    if (!(await podeVerTurma(req.user, turma))) return res.status(403).json({ message: 'Não tem acesso a esta turma.' });
    const [eventos, faltas, calendario] = await Promise.all([
      eventosDasTurmas([turma.id]),
      notasEmFaltaPorTurma([turma.id]),
      lerCalendario(turma.ano_letivo),
    ]);
    const historico = eventos.slice(-20).reverse().map((e) => ({
      trimestre: Number(e.trimestre), nome: NOME_TRIMESTRE[e.trimestre], accao: e.accao,
      motivo: e.motivo, por: e.usuario_nome, em: e.criado_em,
    }));
    return res.json({
      turma: { id: turma.id, nome: turma.nome, serie_classe: turma.serie_classe, ano_letivo: turma.ano_letivo },
      trimestres: linhasEstado(turma.id, estadoPautas(eventos), faltas.get(Number(turma.id)), calendario),
      pode_fechar: geriveisPelo(req.user, turma),
      pode_reabrir: req.user.role === 'admin',
      historico,
    });
  } catch (err) {
    return erroInterno(res);
  }
};

const fecharOuReabrirPauta = async (req, res) => {
  try {
    const turma = await turmaPorId(req.params.turma_id);
    if (!turma) return res.status(404).json({ message: 'Turma não encontrada.' });
    const trimestre = Number(req.body && req.body.trimestre);
    const accao = req.body && req.body.accao;
    if (!TRIMESTRES_PAUTA.includes(trimestre)) return res.status(400).json({ message: 'Trimestre inválido (1, 2, 3 ou 4 para a pauta final).' });
    if (accao !== 'fechar' && accao !== 'reabrir') return res.status(400).json({ message: 'Acção inválida: use fechar ou reabrir.' });

    if (accao === 'fechar' && !geriveisPelo(req.user, turma)) {
      return res.status(403).json({ message: 'Só o administrador ou o coordenador da turma podem fechar a pauta.' });
    }
    if (accao === 'reabrir' && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Só o administrador pode reabrir uma pauta fechada.' });
    }

    const estado = estadoPautas(await eventosDasTurmas([turma.id]));
    const actual = estado.get(`${turma.id}-${trimestre}`);
    const fechada = !!(actual && actual.fechada);
    const finalFechada = !!(estado.get(`${turma.id}-${TRIMESTRE_FINAL}`) || {}).fechada;

    let motivo = null;
    if (accao === 'fechar') {
      if (fechada) return res.status(409).json({ message: `${maiuscula(PAUTA_DE[trimestre])} já está fechada.` });
      if (trimestre === TRIMESTRE_FINAL) {
        const abertos = [1, 2, 3].filter((t) => !(estado.get(`${turma.id}-${t}`) || {}).fechada);
        if (abertos.length) {
          return res.status(409).json({ message: `Antes da pauta final, feche ${abertos.map((t) => PAUTA_DE[t]).join(', ')}.` });
        }
        // Recurso, exame/defesa e 2.ª chamada lançam-se na pauta final: não pode fechar com eles por lançar.
        const [pauta] = await pautasDoAno(turma.ano_letivo, { turmaId: turma.id });
        const pendentes = ((pauta && pauta.alunos) || []).filter((a) => a.resultado === 'recurso'
          || (a.disciplinas || []).some((d) => d.avaliacao_status === 'aguarda_nota_final' || d.avaliacao_status === 'pendente_2a_chamada'));
        if (pendentes.length) {
          const nomes = pendentes.slice(0, 3).map((a) => a.aluno_nome).join(', ');
          return res.status(409).json({
            message: `Há ${pendentes.length} aluno(s) com recurso, exame ou 2.ª chamada por lançar (${nomes}${pendentes.length > 3 ? '…' : ''}). Lance essas notas antes de fechar a pauta final.`,
          });
        }
      }
      if (req.body.motivo) motivo = String(req.body.motivo).trim().slice(0, 500) || null;
    } else {
      if (!fechada) return res.status(409).json({ message: `${maiuscula(PAUTA_DE[trimestre])} não está fechada.` });
      if (trimestre !== TRIMESTRE_FINAL && finalFechada) {
        return res.status(409).json({ message: 'Reabra primeiro a pauta final.' });
      }
      const m = validarMotivo(req.body.motivo);
      if (!m.ok) return res.status(400).json({ message: `Para reabrir, ${m.message.charAt(0).toLowerCase()}${m.message.slice(1)}` });
      motivo = m.value;
    }

    await db.query(
      'INSERT INTO pauta_eventos (turma_id, trimestre, accao, motivo, usuario_id) VALUES (?,?,?,?,?)',
      [turma.id, trimestre, accao, motivo, req.user.id]
    );
    return res.json({
      message: accao === 'fechar'
        ? `${maiuscula(PAUTA_DE[trimestre])} foi fechada: as notas ficam bloqueadas.`
        : `${maiuscula(PAUTA_DE[trimestre])} foi reaberta.`,
    });
  } catch (err) {
    return erroInterno(res);
  }
};

const estadoPautasAno = async (req, res) => {
  try {
    const ano = Number(req.query.ano_letivo) || await anoLetivoPorOmissao();
    const [turmas] = await db.query(
      `SELECT t.id, t.nome, t.serie_classe, t.curso_id, t.ano_letivo, c.nome AS curso_nome
         FROM turmas t LEFT JOIN cursos c ON c.id = t.curso_id
        WHERE t.ano_letivo = ? AND t.ativo = 1
        ORDER BY t.serie_classe, t.nome`,
      [ano]
    );
    const ids = turmas.map((t) => Number(t.id));
    const [eventos, faltas, calendario] = await Promise.all([eventosDasTurmas(ids), notasEmFaltaPorTurma(ids), lerCalendario(ano)]);
    const estado = estadoPautas(eventos);
    return res.json({
      ano_letivo: ano,
      anos: await anosDisponiveis(),
      turmas: turmas.map((t) => ({
        id: t.id,
        nome: t.nome,
        serie_classe: t.serie_classe,
        curso: t.curso_nome || null,
        trimestres: linhasEstado(Number(t.id), estado, faltas.get(Number(t.id)), calendario),
      })),
    });
  } catch (err) {
    return erroInterno(res);
  }
};

// ===== HISTÓRICO DE NOTAS =====

const historicoNotas = async (req, res) => {
  try {
    await ensureGestaoSchema();
    const turma = await turmaPorId(req.params.turma_id);
    if (!turma) return res.status(404).json({ message: 'Turma não encontrada.' });
    const disciplinaId = Number(req.params.disciplina_id);
    if (!(await podeVerTurma(req.user, turma, disciplinaId))) {
      return res.status(403).json({ message: 'Não tem acesso às notas desta disciplina.' });
    }
    const [rows] = await db.query(
      `SELECT h.id, h.periodo, h.nota_anterior, h.nota_nova, h.accao, h.motivo, h.criado_em,
              a.nome AS aluno_nome, u.nome AS usuario_nome, h.matricula_id
         FROM notas_historico h
         INNER JOIN matriculas m ON m.id = h.matricula_id
         INNER JOIN alunos a ON a.id = m.aluno_id
         LEFT JOIN usuarios u ON u.id = h.usuario_id
        WHERE m.turma_id = ? AND h.disciplina_id = ?
        ORDER BY h.criado_em DESC, h.id DESC
        LIMIT 500`,
      [turma.id, disciplinaId]
    );
    return res.json({
      registos: rows.map((r) => ({
        id: r.id,
        matricula_id: r.matricula_id,
        aluno: r.aluno_nome,
        periodo: r.periodo,
        anterior: r.nota_anterior == null ? null : Number(r.nota_anterior),
        nova: r.nota_nova == null ? null : Number(r.nota_nova),
        accao: r.accao,
        motivo: r.motivo,
        por: r.usuario_nome || null,
        em: r.criado_em,
      })),
      alteracoes: rows.filter((r) => r.accao === 'alteracao').length,
    });
  } catch (err) {
    return erroInterno(res);
  }
};

// ===== TRANSIÇÃO DE ANO =====

/** Pauta final de todas as turmas de um ano lectivo, com a mesma função do ecrã da pauta. */
async function pautasDoAno(ano, { turmaId = null } = {}) {
  await ensureConfigAvaliacaoSchema();
  await ensureDisciplinaChaveSchema();
  const [turmas] = await db.query(
    `SELECT t.id, t.nome, t.serie_classe, t.curso_id, t.ano_letivo, t.turno, c.nome AS curso_nome
       FROM turmas t LEFT JOIN cursos c ON c.id = t.curso_id
      WHERE ${turmaId ? 't.id = ?' : 't.ano_letivo = ? AND t.ativo = 1'} ORDER BY t.serie_classe, t.nome`,
    [turmaId || ano]
  );
  if (!turmas.length) return [];
  const ids = turmas.map((t) => Number(t.id));
  const [[disciplinas], [alunos], [configs]] = await Promise.all([
    db.query(
      `SELECT DISTINCT tp.turma_id, d.id, d.nome, d.disciplina_chave
         FROM turma_professores tp INNER JOIN disciplinas d ON d.id = tp.disciplina_id
        WHERE tp.turma_id IN (?) ORDER BY d.nome`,
      [ids]
    ),
    db.query(
      `SELECT m.id AS matricula_id, m.aluno_id, m.turma_id, m.status, a.nome AS aluno_nome
         FROM matriculas m INNER JOIN alunos a ON a.id = m.aluno_id
        WHERE m.turma_id IN (?) AND m.status IN ('ativa', 'concluida')
        ORDER BY a.nome`,
      [ids]
    ),
    db.query('SELECT serie_classe, curso_id, exame_nacional, defesa_final FROM config_avaliacao'),
  ]);
  const matriculaIds = alunos.map((a) => Number(a.matricula_id));
  const [notas] = matriculaIds.length
    ? await db.query(
      `SELECT matricula_id, disciplina_id, periodo, nota FROM notas
        WHERE matricula_id IN (?) AND periodo IN (?)`,
      [matriculaIds, [...PERIODOS_VALIDOS, 'REC', 'EXN', 'DEF', 'CH2']]
    )
    : [[]];
  const configDe = (t) => configs.find((c) => Number(c.serie_classe) === Number(t.serie_classe) && t.curso_id != null && Number(c.curso_id) === Number(t.curso_id))
    || configs.find((c) => Number(c.serie_classe) === Number(t.serie_classe) && c.curso_id == null)
    || { exame_nacional: 0, defesa_final: 0 };

  return turmas.map((t) => {
    const disc = disciplinas.filter((d) => Number(d.turma_id) === Number(t.id));
    const als = alunos.filter((a) => Number(a.turma_id) === Number(t.id));
    const idsTurma = new Set(als.map((a) => Number(a.matricula_id)));
    const daTurma = notas.filter((n) => idsTurma.has(Number(n.matricula_id)));
    const pauta = disc.length && als.length
      ? calcularPautaFinal({
        serieClasse: t.serie_classe,
        config: configDe(t),
        disciplinas: disc,
        alunos: als,
        notasTrim: daTurma.filter((n) => PERIODOS_VALIDOS.includes(n.periodo)),
        notasRec: daTurma.filter((n) => n.periodo === 'REC'),
        notasFinais: daTurma.filter((n) => ['EXN', 'DEF', 'CH2'].includes(n.periodo)),
      })
      : als.map((a) => ({ matricula_id: a.matricula_id, aluno_nome: a.aluno_nome, resultado: 'incompleto' }));
    const porMatricula = new Map(als.map((a) => [Number(a.matricula_id), a]));
    return {
      turma: t,
      alunos: pauta.map((p) => ({ ...p, ...porMatricula.get(Number(p.matricula_id)) })),
    };
  });
}

async function planoTransicao(ano) {
  const anoDestino = ano + 1;
  const pautas = await pautasDoAno(ano);
  const ids = pautas.map((p) => Number(p.turma.id));
  const [eventos, [turmasDestino], [ultimas], [jaMatriculados]] = await Promise.all([
    eventosDasTurmas(ids),
    db.query(
      `SELECT t.id, t.nome, t.serie_classe, t.curso_id, t.turno, c.nome AS curso_nome,
              (SELECT COUNT(*) FROM matriculas m WHERE m.turma_id = t.id AND m.status = 'ativa') AS alunos
         FROM turmas t LEFT JOIN cursos c ON c.id = t.curso_id
        WHERE t.ano_letivo = ? AND t.ativo = 1 ORDER BY t.serie_classe, t.nome`,
      [anoDestino]
    ),
    db.query('SELECT curso_id, MAX(serie_classe) AS ultima FROM turmas WHERE curso_id IS NOT NULL GROUP BY curso_id'),
    db.query(
      `SELECT m.aluno_id, m.turma_id, t.nome AS turma_nome FROM matriculas m
         INNER JOIN turmas t ON t.id = m.turma_id
        WHERE m.ano_letivo = ? AND m.status = 'ativa'`,
      [anoDestino]
    ),
  ]);
  const estado = estadoPautas(eventos);
  const novaPorAluno = new Map(jaMatriculados.map((m) => [Number(m.aluno_id), m]));
  const ultimaDe = (cursoId) => Number((ultimas.find((u) => Number(u.curso_id) === Number(cursoId)) || {}).ultima || 12);

  const resumo = { transita: 0, repete: 0, conclui: 0, escolher_curso: 0, pendente: 0, feita: 0 };
  const turmas = pautas.map(({ turma, alunos }) => {
    const finalFechada = !!(estado.get(`${turma.id}-${TRIMESTRE_FINAL}`) || {}).fechada;
    const lista = alunos.map((a) => {
      const categoria = categoriaResultado(a.resultado);
      const nova = novaPorAluno.get(Number(a.aluno_id));
      let proposta;
      if (nova) {
        proposta = { accao: 'feita', motivo: `Já matriculado em ${nova.turma_nome} (${anoDestino}).`, turma_destino_id: Number(nova.turma_id) };
      } else if (a.status === 'concluida') {
        proposta = { accao: 'feita', motivo: 'Matrícula já encerrada.' };
      } else if (!finalFechada) {
        proposta = { accao: 'pendente', motivo: 'Pauta final por fechar.' };
      } else {
        proposta = propostaTransicao({ categoria, turma, ultimaClasse: ultimaDe(turma.curso_id), turmasDestino });
      }
      resumo[proposta.accao] = (resumo[proposta.accao] || 0) + 1;
      return {
        matricula_id: Number(a.matricula_id),
        aluno_id: Number(a.aluno_id),
        aluno_nome: a.aluno_nome,
        resultado: a.resultado,
        categoria,
        ...proposta,
      };
    });
    return {
      id: Number(turma.id),
      nome: turma.nome,
      serie_classe: Number(turma.serie_classe),
      curso: turma.curso_nome || null,
      pauta_final_fechada: finalFechada,
      alunos: lista,
    };
  });
  return {
    ano_letivo: ano,
    ano_destino: anoDestino,
    resumo,
    turmas,
    turmas_destino: turmasDestino.map((t) => ({
      id: Number(t.id), nome: t.nome, serie_classe: Number(t.serie_classe),
      curso: t.curso_nome || null, turno: t.turno, alunos: Number(t.alunos || 0),
    })),
  };
}

const previsualizarTransicao = async (req, res) => {
  try {
    const ano = Number(req.query.ano_letivo) || await anoLetivoPorOmissao();
    const plano = await planoTransicao(ano);
    return res.json({ ...plano, anos: await anosDisponiveis() });
  } catch (err) {
    return erroInterno(res);
  }
};

const confirmarTransicao = async (req, res) => {
  const ano = Number(req.body && req.body.ano_letivo);
  const itens = Array.isArray(req.body && req.body.itens) ? req.body.itens : null;
  if (!Number.isInteger(ano) || !itens || !itens.length) {
    return res.status(400).json({ message: 'Indique o ano lectivo e os alunos a transitar.' });
  }
  if (itens.length > 3000) return res.status(400).json({ message: 'Demasiados alunos num só pedido.' });
  try {
    const plano = await planoTransicao(ano);
    const porMatricula = new Map();
    for (const t of plano.turmas) for (const a of t.alunos) porMatricula.set(a.matricula_id, a);

    const aplicar = [];
    const recusados = [];
    for (const item of itens) {
      const a = porMatricula.get(Number(item.matricula_id));
      if (!a) { recusados.push({ matricula_id: item.matricula_id, motivo: 'Matrícula não encontrada neste ano lectivo.' }); continue; }
      if (a.accao === 'transita' || a.accao === 'repete') {
        const destino = Number(item.turma_destino_id || a.turma_destino_id);
        if (!destino || !(a.turmas_possiveis || []).includes(destino)) {
          recusados.push({ matricula_id: a.matricula_id, aluno: a.aluno_nome, motivo: 'Turma de destino inválida para este aluno.' });
          continue;
        }
        aplicar.push({ ...a, turma_destino_id: destino });
      } else if (a.accao === 'conclui') {
        aplicar.push({ ...a, turma_destino_id: null });
      } else {
        recusados.push({ matricula_id: a.matricula_id, aluno: a.aluno_nome, motivo: a.motivo || 'Sem transição possível.' });
      }
    }
    if (!aplicar.length) {
      return res.status(409).json({ message: 'Nenhum dos alunos indicados pode transitar agora.', recusados });
    }

    const conn = await db.getConnection();
    const feitos = { transita: 0, repete: 0, conclui: 0 };
    try {
      await conn.beginTransaction();
      for (const a of aplicar) {
        if (a.turma_destino_id) {
          await conn.query(
            `INSERT INTO matriculas (aluno_id, turma_id, ano_letivo, status) VALUES (?,?,?,'ativa')`,
            [a.aluno_id, a.turma_destino_id, plano.ano_destino]
          );
        }
        await conn.query(`UPDATE matriculas SET status = 'concluida' WHERE id = ? AND status = 'ativa'`, [a.matricula_id]);
        feitos[a.accao] += 1;
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
    return res.json({
      message: `Transição aplicada: ${feitos.transita} transitaram, ${feitos.repete} repetem a classe e ${feitos.conclui} concluíram.`,
      feitos,
      recusados,
    });
  } catch (err) {
    return erroInterno(res);
  }
};

module.exports = {
  obterCalendario,
  guardarCalendario,
  estadoPautaTurma,
  fecharOuReabrirPauta,
  estadoPautasAno,
  historicoNotas,
  previsualizarTransicao,
  confirmarTransicao,
};

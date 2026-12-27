const db = require('../config/database');

let ensured = null;

/**
 * Tabelas da gestão do ano lectivo (criadas se ainda não existirem):
 *  - notas_historico: cada lançamento e alteração de nota (valor anterior, novo, quem, quando, motivo);
 *  - calendario_escolar: datas dos 3 trimestres e prazo de lançamento de notas, por ano lectivo;
 *  - pauta_eventos: fecho e reabertura das pautas por turma e trimestre (4 = pauta final).
 * Só cria tabelas; não altera dados existentes.
 */
const TABELAS = [
  `CREATE TABLE IF NOT EXISTS notas_historico (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nota_id INT NULL,
    matricula_id INT NOT NULL,
    disciplina_id INT NOT NULL,
    periodo VARCHAR(8) NOT NULL,
    nota_anterior DECIMAL(5,2) NULL,
    nota_nova DECIMAL(5,2) NULL,
    accao VARCHAR(16) NOT NULL,
    motivo VARCHAR(500) NULL,
    usuario_id INT NULL,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_notas_historico_md (matricula_id, disciplina_id),
    INDEX idx_notas_historico_data (criado_em)
  )`,
  `CREATE TABLE IF NOT EXISTS calendario_escolar (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ano_letivo INT NOT NULL,
    trimestre TINYINT NOT NULL,
    data_inicio DATE NOT NULL,
    data_fim DATE NOT NULL,
    prazo_notas DATE NULL,
    atualizado_por INT NULL,
    atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_calendario_ano_trimestre (ano_letivo, trimestre)
  )`,
  `CREATE TABLE IF NOT EXISTS pauta_eventos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    turma_id INT NOT NULL,
    trimestre TINYINT NOT NULL,
    accao VARCHAR(10) NOT NULL,
    motivo VARCHAR(500) NULL,
    usuario_id INT NULL,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_pauta_eventos_turma (turma_id, trimestre)
  )`,
];

async function ensureGestaoSchema() {
  if (!ensured) {
    ensured = (async () => {
      for (const sql of TABELAS) await db.query(sql);
    })().catch((err) => {
      ensured = null;
      throw err;
    });
  }
  return ensured;
}

module.exports = { ensureGestaoSchema, TABELAS_GESTAO: TABELAS };

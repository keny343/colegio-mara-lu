/**
 * Migração idempotente: classes explícitas por disciplina.
 * Converte os intervalos existentes numa lista de classes, sem perder dados.
 * Execute: npm run migrate:disciplina-classes
 */
const db = require('../src/config/database');

const classes = Array.from({ length: 14 }, (_, classe) =>
  `SELECT ${classe} AS serie_classe`
).join(' UNION ALL ');

(async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS disciplina_classes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        disciplina_id INT NOT NULL,
        serie_classe INT NOT NULL,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_disciplina_classes_disciplina
          FOREIGN KEY (disciplina_id) REFERENCES disciplinas(id) ON DELETE CASCADE,
        CONSTRAINT uq_disciplina_classe UNIQUE (disciplina_id, serie_classe),
        INDEX idx_disciplina_classes_serie (serie_classe)
      ) ENGINE=InnoDB
    `);

    await db.query(`
      INSERT IGNORE INTO disciplina_classes (disciplina_id, serie_classe)
      SELECT d.id, classes.serie_classe
      FROM disciplinas d
      CROSS JOIN (${classes}) AS classes
      WHERE classes.serie_classe >= COALESCE(d.serie_min, 0)
        AND classes.serie_classe <= COALESCE(d.serie_max, 13)
    `);

    const [[resultado]] = await db.query('SELECT COUNT(*) AS total FROM disciplina_classes');
    console.log(`OK: classes explícitas verificadas. Relações existentes: ${resultado.total}.`);
    process.exit(0);
  } catch (err) {
    console.error('Erro na migração de classes das disciplinas:', err.message);
    process.exit(1);
  }
})();

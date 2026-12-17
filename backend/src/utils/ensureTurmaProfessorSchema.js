const database = require('../config/database');

let ensurePromise = null;

/**
 * Garante o suporte a vários professores por turma/disciplina.
 * Os registos existentes recebem responsabilidade "titular" por omissão.
 * O índice impede duplicar o mesmo professor na mesma turma e disciplina,
 * mas permite vários professores diferentes nessa combinação.
 *
 * Quando já existem duplicados históricos exactos, preserva-os e não tenta
 * criar o índice; a validação do endpoint continua a impedir novas duplicações.
 */
async function ensureTurmaProfessorSchema(db = database) {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const [columns] = await db.query(
        `SELECT COLUMN_NAME
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'turma_professores'
           AND COLUMN_NAME = 'responsabilidade'`
      );

      if (columns.length === 0) {
        try {
          await db.query(
            `ALTER TABLE turma_professores
             ADD COLUMN responsabilidade ENUM('titular', 'coadjuvante', 'substituto')
             NOT NULL DEFAULT 'titular'`
          );
        } catch (error) {
          if (error.code !== 'ER_DUP_FIELDNAME') throw error;
        }
      }

      const [indexes] = await db.query(
        `SELECT INDEX_NAME
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'turma_professores'
           AND INDEX_NAME = 'uq_turma_disciplina_professor'`
      );

      if (indexes.length === 0) {
        const [duplicates] = await db.query(
          `SELECT turma_id, disciplina_id, professor_id
           FROM turma_professores
           GROUP BY turma_id, disciplina_id, professor_id
           HAVING COUNT(*) > 1
           LIMIT 1`
        );

        if (duplicates.length === 0) {
          try {
            await db.query(
              `ALTER TABLE turma_professores
               ADD UNIQUE KEY uq_turma_disciplina_professor
               (turma_id, disciplina_id, professor_id)`
            );
          } catch (error) {
            if (error.code !== 'ER_DUP_KEYNAME') throw error;
          }
        } else {
          console.warn(
            '[ensureTurmaProfessorSchema] Existem atribuições duplicadas antigas; foram preservadas e o índice único não foi criado.'
          );
        }
      }
    })();
  }

  try {
    await ensurePromise;
  } catch (error) {
    ensurePromise = null;
    throw error;
  }
}

module.exports = { ensureTurmaProfessorSchema };

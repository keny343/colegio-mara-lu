-- Modelo analítico (esquema em estrela) e fotografias do impacto das decisões.
--
-- As vistas não copiam dados nem alteram as tabelas operacionais: são uma
-- camada de leitura organizada para análise (factos + dimensões), usada pelo
-- BI e consultável pelo utilizador analítico (só leitura).
--
--   bi_fact_avaliacao (1 linha por aluno × disciplina × trimestre)
--        ├── bi_dim_aluno       (aluno)
--        ├── bi_dim_turma       (turma, classe, curso, turno, ano lectivo)
--        ├── bi_dim_disciplina  (disciplina, curso)
--        └── bi_dim_tempo       (ano lectivo × trimestre)
--   bi_fact_assiduidade (1 linha por aluno × disciplina × mês)
--   bi_fact_matricula   (1 linha por matrícula, com o estado)

CREATE OR REPLACE VIEW bi_dim_aluno AS
SELECT a.id AS aluno_id,
       a.nome,
       a.sexo,
       YEAR(a.data_nascimento) AS ano_nascimento
FROM alunos a;

CREATE OR REPLACE VIEW bi_dim_turma AS
SELECT t.id AS turma_id,
       t.nome AS turma,
       t.serie_classe AS classe,
       CASE WHEN t.serie_classe <= 6 THEN 'Primário' WHEN t.serie_classe <= 9 THEN 'I Ciclo' ELSE 'II Ciclo' END AS nivel,
       t.curso_id,
       c.nome AS curso,
       t.turno,
       t.ano_letivo,
       CASE WHEN t.serie_classe <= 6 THEN 10 ELSE 20 END AS escala_maxima,
       t.ativo
FROM turmas t
LEFT JOIN cursos c ON c.id = t.curso_id;

CREATE OR REPLACE VIEW bi_dim_disciplina AS
SELECT d.id AS disciplina_id,
       d.nome AS disciplina,
       d.curso_id,
       c.nome AS curso,
       d.ativo
FROM disciplinas d
LEFT JOIN cursos c ON c.id = d.curso_id;

CREATE OR REPLACE VIEW bi_dim_tempo AS
SELECT DISTINCT t.ano_letivo, p.trimestre,
       CONCAT(t.ano_letivo, '-T', p.trimestre) AS tempo_id
FROM turmas t
CROSS JOIN (SELECT 1 AS trimestre UNION ALL SELECT 2 UNION ALL SELECT 3) p;

CREATE OR REPLACE VIEW bi_fact_avaliacao AS
SELECT n.matricula_id,
       m.aluno_id,
       m.turma_id,
       n.disciplina_id,
       m.ano_letivo,
       CAST(LEFT(n.periodo, 1) AS UNSIGNED) AS trimestre,
       CONCAT(m.ano_letivo, '-T', LEFT(n.periodo, 1)) AS tempo_id,
       MAX(CASE WHEN RIGHT(n.periodo, 2) = 'PP' THEN n.nota END) AS nota_parcial,
       MAX(CASE WHEN RIGHT(n.periodo, 2) = 'PT' THEN n.nota END) AS nota_trimestral,
       CASE WHEN COUNT(DISTINCT n.periodo) = 2 THEN AVG(n.nota) END AS media_trimestral,
       CASE WHEN t.serie_classe <= 6 THEN 10 ELSE 20 END AS escala_maxima,
       CASE WHEN COUNT(DISTINCT n.periodo) = 2
            THEN CASE WHEN AVG(n.nota) >= (CASE WHEN t.serie_classe <= 6 THEN 5 ELSE 10 END) THEN 1 ELSE 0 END
       END AS positiva
FROM notas n
INNER JOIN matriculas m ON m.id = n.matricula_id
INNER JOIN turmas t ON t.id = m.turma_id
WHERE n.periodo IN ('1PP', '1PT', '2PP', '2PT', '3PP', '3PT')
GROUP BY n.matricula_id, m.aluno_id, m.turma_id, n.disciplina_id, m.ano_letivo, LEFT(n.periodo, 1), t.serie_classe;

CREATE OR REPLACE VIEW bi_fact_assiduidade AS
SELECT f.matricula_id,
       m.aluno_id,
       m.turma_id,
       f.disciplina_id,
       m.ano_letivo,
       DATE_FORMAT(f.data_falta, '%Y-%m') AS mes,
       COUNT(*) AS faltas,
       SUM(CASE WHEN f.justificativa IS NULL OR f.justificativa = '' THEN 1 ELSE 0 END) AS injustificadas
FROM faltas f
INNER JOIN matriculas m ON m.id = f.matricula_id
GROUP BY f.matricula_id, m.aluno_id, m.turma_id, f.disciplina_id, m.ano_letivo, DATE_FORMAT(f.data_falta, '%Y-%m');

CREATE OR REPLACE VIEW bi_fact_matricula AS
SELECT m.id AS matricula_id,
       m.aluno_id,
       m.turma_id,
       m.ano_letivo,
       m.status,
       DATE(m.data_matricula) AS data_matricula
FROM matriculas m;

-- Impacto das decisões: estado de cada aluno no momento em que a decisão foi
-- enviada (grupo «tratado» = abrangido pelo alerta; «referencia» = restantes).
CREATE TABLE IF NOT EXISTS bi_decisoes_fotografia (
  decisao_id INT NOT NULL,
  matricula_id INT NOT NULL,
  grupo VARCHAR(12) NOT NULL,
  media_pct DECIMAL(6,2) NOT NULL,
  negativas INT NOT NULL,
  PRIMARY KEY (decisao_id, matricula_id),
  INDEX idx_bi_foto_grupo (decisao_id, grupo)
);

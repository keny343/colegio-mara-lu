-- Apoio à decisão: metas da direcção e seguimento dos alertas enviados.
-- Só cria tabelas novas (o backend também as cria na primeira utilização).
CREATE TABLE IF NOT EXISTS bi_metas (
  chave VARCHAR(40) NOT NULL PRIMARY KEY,
  valor DECIMAL(8,2) NOT NULL,
  margem DECIMAL(8,2) NOT NULL,
  actualizado_por INT NULL,
  actualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bi_decisoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tipo VARCHAR(20) NOT NULL,
  usuario_id INT NOT NULL,
  titulo VARCHAR(255) NOT NULL,
  valor_inicial DECIMAL(10,2) NOT NULL,
  criado_por INT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bi_decisoes_criado (criado_em),
  INDEX idx_bi_decisoes_usuario (usuario_id)
);

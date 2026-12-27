# Gestão do ano lectivo

Quatro funções que fecham o ciclo de um ano lectivo: histórico de notas, calendário escolar, fecho de pautas e transição de ano.
Regras em `backend/src/utils/gestaoRules.js` (funções puras, `tests/gestaoRules.test.js`), gravação de notas em
`backend/src/services/notasRegisto.js` (`tests/notasRegisto.test.js`) e rotas em `backend/src/controllers/gestaoController.js`.
Página do administrador: **Ano lectivo** (`/admin/ano-lectivo`). O estado da pauta e o histórico aparecem também na página **Notas**.

## Tabelas novas

Criadas automaticamente no primeiro uso (`utils/ensureGestaoSchema.js`) e incluídas em `database.sql`. Só se criam tabelas; nenhum dado existente é alterado.

| Tabela | Conteúdo |
| --- | --- |
| `notas_historico` | Cada lançamento e alteração: nota anterior, nota nova, acção, motivo, quem e quando |
| `calendario_escolar` | Início, fim e prazo de lançamento de notas de cada trimestre, por ano lectivo |
| `pauta_eventos` | Fecho e reabertura da pauta de cada turma por trimestre (4 = pauta final), com motivo |

## Regras

- **Histórico de notas.** Todas as rotas de notas (trimestres, recurso, exame/defesa e 2.ª chamada) gravam através de `gravarNota`.
  Alterar uma nota já lançada exige motivo (mínimo 5 caracteres); gravar o mesmo valor não altera nada. Nota e histórico são gravados na mesma transacção.
- **Calendário.** Três trimestres por ordem, sem sobreposição, início antes do fim; o prazo de notas é opcional.
  É usado para mostrar o prazo na página Notas e para atribuir cada falta ao seu trimestre no modelo preditivo (variável «faltas injustificadas no trimestre anterior»).
- **Fecho de pautas.** Fecha o administrador ou o coordenador da turma; reabre só o administrador, com motivo.
  Uma pauta fechada bloqueia o lançamento e a alteração das notas desse trimestre (erro 409 `PAUTA_FECHADA`).
  A pauta final só fecha com os três trimestres fechados e sem recurso, exame ou 2.ª chamada por lançar; fechada, bloqueia todas as notas da turma.
- **Transição de ano.** Só para turmas com a pauta final fechada. Proposta por aluno a partir da pauta final:
  transita (classe seguinte, mesma área, preferindo o mesmo turno), repete, conclui (última classe do curso), escolher curso (fim da 9.ª: matrícula manual) ou pendente.
  Ao confirmar, cria-se a matrícula do ano seguinte e a do ano anterior passa a `concluida`, numa transacção; o servidor volta a validar cada aluno.
  As pautas e relatórios de turmas antigas continuam a mostrar os alunos com matrícula concluída.

## Rotas

| Método | Rota | Quem |
| --- | --- | --- |
| GET | `/api/staff/calendario` (`/api/professor/calendario`) | quem acede a notas |
| PUT | `/api/admin/calendario` | administrador |
| GET | `/api/staff/turmas/:turma_id/pauta-estado` (`/api/professor/…`) | admin, coordenador do âmbito, professor da turma |
| POST | `/api/staff/turmas/:turma_id/pauta-fecho` | fechar: admin ou coordenador; reabrir: admin |
| GET | `/api/admin/pautas-estado?ano_letivo=` | administrador |
| GET | `/api/staff/turmas/:turma_id/notas/:disciplina_id/historico` (`/api/professor/…`) | admin, coordenador do âmbito, professor da disciplina |
| GET / POST | `/api/admin/transicao` | administrador |

## Efeito nos painéis

Os painéis de BI e o portal do aluno mostram as matrículas activas. Depois da transição, esses alunos aparecem no novo ano (ainda sem notas);
os resultados do ano anterior continuam nas pautas das turmas antigas.

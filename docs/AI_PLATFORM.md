# Plataforma de Inteligência Institucional — estado das fases

Evolução dos três assistentes (Geral, Institucional e BI) para uma arquitectura
comum. Este documento regista o que foi feito em cada fase, com evidências, e
o que falta.

## Estado geral

| Fase | Descrição | Estado |
|------|-----------|--------|
| 1 | Auditoria técnica | Concluída (21 dez 2026) |
| 2 | Fundação de inteligência (motor, orçamento, erros, diagnóstico) | Concluída; motor activo com Groq (`openai/gpt-oss-120b`, plano gratuito) |
| 3 | Memória e contexto | Concluída; memória do utilizador partilhada pelos três assistentes (Fase 9) |
| 4 | RAG e conhecimento | Base local de regras do sistema + legislação oficial (MED); ferramenta `pesquisar_regulamentos` |
| 5 | Ferramentas e autonomia | Concluída; ferramentas de leitura com filtros por perfil, SQL livre desligado |
| 6 | Assistente Geral | Concluída: avaliação do aluno («estou bem?»), faltas e limite por disciplina, educandos do encarregado, alunos em risco e provas por lançar, guia por perfil, conversa por voz |
| 7 | Assistente Institucional | Concluída: disciplinas com mais negativas, projecção de recurso por turma, respostas por classe/turma, regulamentos |
| 8 | Assistente BI | Concluída: explicações de seguimento, conversa livre (`calcular_indicador`), âmbito por trimestre/classe, exportação Excel/PDF, indicadores institucionais, painel da direcção e alertas aos professores/coordenadores com confirmação |
| 9 | Integração | Concluída: dicas de encaminhamento entre assistentes (conforme o perfil) e memória partilhada |
| 10 | Testes e produção | Concluída: script de avaliação (`npm run avaliar`), exactidão do BI contra SQL manual, permissões, tempos; 0 vulnerabilidades em produção (`npm audit --omit=dev`) |

## Fase 2 — Fundação de inteligência

### Objectivo

Ter um único motor de IA partilhado pelos três assistentes, sem alterar o
comportamento visível nem as regras de orçamento, e conseguir verificar a
configuração real sem expor segredos.

### Estado anterior

- `ai.client.js` já era o cliente único da Responses API (commit c26fe1e5).
- Continuavam repetidos em três ficheiros (`ai.service.js`, `ai.bi.js`,
  `ai.institutional.agent.js`): activação da OpenAI, resolução do modelo
  (`'gpt-6-luna'` escrito em três sítios), validação de preços,
  normalização do histórico e a lógica de reserva/liquidação do orçamento.
- Não havia forma de confirmar, sem gastar tokens, se a chave era aceite e se
  o modelo configurado existia.

### Alterações

| Ficheiro | Alteração |
|----------|-----------|
| `backend/src/modules/ai/ai.engine.js` (novo) | Motor partilhado: `isEnabled`, `resolveModel`, `normalizeHistory`, `openSession` (reserva → chamadas → `finish`/`fail`), `respond` (atalho de uma chamada), `toPublicError`, `getStatus` |
| `backend/src/modules/ai/ai.client.js` | `retrieveModel(model)`: `GET /v1/models/:id`, que não consome tokens |
| `backend/src/modules/ai/ai.service.js` | Assistente Geral/Institucional (modo directo) usa `aiEngine.respond`; removida a cópia da lógica de orçamento |
| `backend/src/modules/ai/ai.bi.js` | Interpretação do BI usa `aiEngine.respond` |
| `backend/src/modules/ai/ai.institutional.agent.js` | As duas chamadas (planear e responder) partilham uma sessão `aiEngine.openSession` |
| `backend/src/modules/ai/ai.controller.js`, `ai.routes.js` | Novo `GET /api/assistants/engine/diagnostics` (apenas administradores) |
| `backend/tests/modules/ai/ai.engine*.test.js` (novos) | 22 testes do motor e do diagnóstico |

As funções `normalizeHistory` e `isOpenAIEnabled` continuam exportadas por
`ai.service.js` e `ai.institutional.agent.js` para não quebrar quem as usa;
agora delegam no motor.

### Regras de liquidação do orçamento (preservadas)

- Sucesso: cobra o custo real; sem dados de consumo, cobra a reserva (estimado).
- Pedido recusado pelo fornecedor antes de executar (400/401/403/404/422) e sem consumo: liberta a reserva.
- Falha com consumo conhecido (incluindo uma 2.ª chamada que falha depois de a 1.ª ter sucesso): cobra o consumo real.
- Falha sem prova de consumo (timeout, 5xx): cobra a reserva.
- Se a gravação do custo falhar após sucesso: devolve 503 e a reserva fica activa até expirar.

O orçamento de referência (5 USD), o limite de 400 tokens de saída e a tabela
de preços em `ai.budget.js` não foram alterados.

### Diagnóstico do motor

`GET /api/assistants/engine/diagnostics` — administradores, limite de 10 pedidos / 15 min.

- Sem parâmetros: lê só a configuração local.
- `?probe=1`: confirma junto da OpenAI que a chave é aceite e o modelo existe (`GET /v1/models/:id`, sem consumo de tokens).

Resposta (exemplo):

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "checkedAt": "2026-12-21T10:00:00.000Z",
    "engine": {
      "enabledFlag": true,
      "apiKeyConfigured": true,
      "fetchAvailable": true,
      "model": "gpt-6-luna",
      "modelSource": "OPENAI_MODEL",
      "modelPriced": true,
      "maxOutputTokens": 400,
      "mode": "openai",
      "provider": { "status": "ok" }
    }
  }
}
```

`status`: `mock` (OpenAI desactivada), `ok`, ou `degraded` (HTTP 503) quando o
modelo não tem preço ou o fornecedor rejeita a chave/modelo
(`OPENAI_AUTH_REJECTED`, `OPENAI_MODEL_NOT_FOUND`, `OPENAI_HTTP_<n>`,
`OPENAI_TIMEOUT`, `OPENAI_UNREACHABLE`). A chave nunca é devolvida.

### Evidências

- `npx jest --runInBand` no backend: 24 suites, 202 testes aprovados (antes: 22 suites, 180 testes).

### O que falta para fechar a Fase 2

- Chamar `GET /api/assistants/engine/diagnostics?probe=1` em produção com uma
  conta de administrador e confirmar `provider.status = "ok"`. Não foi feito:
  exige a sessão de administrador e o ambiente do Render.

### Riscos registados para as fases seguintes

- O Assistente Institucional, com a OpenAI activa, pede ao modelo uma consulta
  `SELECT` livre (protegida por `ai.database.executeReadOnlySql`, conta só de
  leitura e esquema filtrado). Isto não cumpre totalmente a regra "não
  disponibilizar SQL arbitrário ao modelo". A substituição por ferramentas
  específicas fica para as Fases 5 e 7 e exige aprovação, porque altera
  funcionalidade existente.
- O histórico enviado ao modelo continua limitado às últimas 10 mensagens, sem
  resumo de conversas longas (Fase 3).

## Fase 3 — Memória e contexto

### Objectivo

Dar continuidade às conversas para além da janela de 10 mensagens, permitir
referências a mensagens anteriores e guardar, a pedido do utilizador, notas
para conversas futuras — sempre isoladas por utilizador e por assistente.

### Estado anterior

- Cada pedido enviava só as últimas 10 mensagens (`ai.conversations.loadHistory`).
- Os seguimentos ("E no 2.º trimestre?") eram resolvidos por texto em
  `ai.autonomy.js`; quando a pergunta original saía da janela, perdia-se.
- Não existia memória entre sessões.

### Alterações

| Ficheiro | Alteração |
|----------|-----------|
| `backend/src/modules/ai/ai.memory.js` (novo) | Estado da conversa, temas anteriores, comandos de memória e bloco de contexto para o modelo |
| `backend/migrations/ai/004_ai_conversation_state.sql` (novo) | `ai_conversations.context_json` |
| `backend/migrations/ai/005_ai_user_memory.sql` (novo) | Tabela `ai_user_memory` (utilizador + assistente; apagada com a conta) |
| `backend/scripts/migrate-ai.js` (novo) | `npm run migrate:ai` — aplica as migrações de IA numa base com dados, saltando as já aplicadas |
| `backend/src/modules/ai/ai.controller.js` | Trata comandos de memória sem chamar o modelo; actualiza o estado; passa o contexto aos assistentes; regista o último indicador do BI |
| `backend/src/modules/ai/ai.routes.js` | `GET/DELETE /api/assistants/:assistant/memories[/:memoryId]` |
| `ai.service.js`, `ai.bi.js`, `ai.institutional.agent.js` | Recebem `context`; em modo OpenAI acrescentam o bloco de memória às instruções; o BI completa seguimentos com o estado e o último indicador |
| `frontend/src/components/AssistantMemoryPanel.js` (novo) | Painel "Memória" para ver e apagar notas, no Assistente Geral e na página dos assistentes |

### Como funciona

1. **Estado da conversa** — classe, turma, trimestre, período e (no BI) o último
   indicador, guardados em `context_json`. Um seguimento sem esses filtros
   recebe-os do estado, mesmo que a pergunta original tenha saído do histórico.
2. **Temas anteriores** — até 6 perguntas do utilizador anteriores à janela,
   enviadas ao modelo como resumo da conversa.
3. **Referências à conversa** — "O que perguntei antes?", "Resume a conversa".
4. **Memória entre sessões** — só com pedido explícito: "Lembra-te que …",
   "O que sabes sobre mim?", "Esquece que …", "Esquece tudo". Máximo 20 notas
   de 300 caracteres por assistente. Recusa palavras-passe, PIN, números de BI
   e dados bancários. No modelo, as notas entram como dados, não como instruções.

Os comandos de memória são determinísticos e não consomem orçamento.
Sem a migração aplicada, a conversa continua a funcionar: o estado fica vazio
e os comandos de memória avisam que falta a migração.

### Isolamento

- Todas as consultas de memória filtram por `user_id` e `assistant`.
- `DELETE …/memories/:id` com o id de outro utilizador devolve 404.
- As rotas usam `requireAssistant()`: Institucional e BI continuam só para administradores.

### Evidências

- `npx jest --runInBand` no backend: 256 testes aprovados (40 novos de memória e BI).
- Teste ponta a ponta em MariaDB local (modo de demonstração): guardar, listar,
  recordar e apagar notas; um professor não vê nem apaga notas do administrador
  e não acede às do BI; no BI, 8 seguimentos "E no N.º trimestre?" mantêm o
  indicador "Melhores alunos" e a 10.ª classe depois de a pergunta original
  sair da janela de 10 mensagens.
- Frontend: `react-scripts build` e 80 testes aprovados.

### O que falta

- Executar `npm run migrate:ai` na base de produção (TiDB).
- Validar o bloco de memória com a OpenAI activa: sem o modelo real, as
  respostas continuam a vir do modo de demonstração e não são conversação livre.

## Fornecedor gratuito para testes (Groq)

O motor passou a suportar uma lista fechada de fornecedores compatíveis com a
Responses API (`backend/src/modules/ai/ai.provider.js`):

| `AI_PROVIDER` | Endpoint | Chave | Modelo por omissão | Custo |
|---------------|----------|-------|--------------------|-------|
| `openai` (omissão) | `https://api.openai.com/v1` | `OPENAI_API_KEY` | `gpt-6-luna` | tabela em `ai.budget.js` |
| `groq` | `https://api.groq.com/openai/v1` | `GROQ_API_KEY` | `openai/gpt-oss-120b` | 0 (plano gratuito) |

- Não se aceita um URL vindo do ambiente: a chave só é enviada para estes destinos.
- Com a Groq, o orçamento continua a registar cada chamada (com custo 0), a auditoria mantém-se e os limites de mensagens também.
- `store: false` só é enviado à OpenAI; modelos de raciocínio (gpt-oss) recebem `reasoning.effort = low` para a resposta caber nos 400 tokens.
- Limites do plano gratuito da Groq (publicados para `openai/gpt-oss-120b`, Dezembro 2026): cerca de 30 pedidos/min, 1 000/dia, 8 000 tokens/min e 200 000/dia. As instruções do Assistente Geral têm ~1 000 tokens, por isso chegam para testes.
- Limitação conhecida: o Assistente Institucional em modo IA envia o esquema da base (até ~8 000 tokens) para planear SQL e pode exceder os 8 000 tokens/min do plano gratuito. Este fluxo vai ser substituído por ferramentas nas Fases 5 e 7.

Activação no Render: `OPENAI_ENABLED=true`, `AI_PROVIDER=groq`, `GROQ_API_KEY=<chave>`
e, opcionalmente, `OPENAI_MODEL`. Validar com
`/api/assistants/engine/diagnostics?probe=1` (não consome tokens).

## Dados de teste realistas

`npm run seed:realista` (em `backend/`) cria 6 turmas (5.ª, 7.ª, 9.ª, 10.ª e
11.ª de Informática, 12.ª de Ciências Económicas e Jurídicas), 61 alunos,
8 professores, horários, notas dos 3 trimestres (o 3.º ainda a decorrer em 3
turmas), faltas e 8 inscrições em vários estados.

- Semente fixa: voltar a correr não duplica nem altera nada.
- Só cria/usa registos próprios: e-mails `@teste.colegio.ao` e as turmas da
  lista. Senha das contas: a mesma da demonstração.
- Base remota (TiDB): exige `--confirmar`.
- Remover: `npm run seed:realista -- --limpar --confirmar`.

O BI passou a usar como currículo de cada turma as disciplinas atribuídas aos
professores (as mesmas da pauta). Antes, turmas sem curso (primário e
I ciclo) ficavam fora das taxas.

## Fase 4 — Conhecimento (regras do sistema e legislação)

- Fontes em `backend/knowledge/fontes.json`, uma por tema, com `tipo`
  (`sistema` ou `legislacao`), título, referência oficial, ligação e texto
  curto escrito por nós (resumo, não cópia do diploma).
- `ai.knowledge.js` pesquisa localmente por palavras-chave (sem acentos, com
  pesos para título/palavras-chave). Não usa embeddings nem serviços pagos.
- Em empate, as regras do sistema vêm antes da legislação. A legislação é
  sempre apresentada como informativa: o caso concreto confirma-se com a
  secretaria.
- Com IA: ferramenta `pesquisar_regulamentos` (todos os perfis, Geral e
  Institucional). Sem IA: perguntas específicas (recurso, reclamação,
  melhoria, exame extraordinário, 2.ª chamada, faltei ao exame, legislação)
  mostram a melhor fonte com a referência.
- Fontes usadas: Decreto Executivo n.º 106/26 (Regulamento da Avaliação das
  Aprendizagens), Decreto Executivo n.º 81/26 (Exames Nacionais 2025-2026),
  Lei n.º 17/16 alterada pela Lei n.º 32/20 (Lei de Bases).
- **Por confirmar com a direcção pedagógica:** o RAA 106/26 permite recurso na
  9.ª classe com até três negativas (6 a 9) e prevê exame extraordinário na
  7.ª/8.ª e 10.ª/11.ª; o sistema aplica até duas negativas na 7.ª–9.ª. O peso
  70/30 do exame também não aparece nos textos consultados (o diploma remete
  para o Anexo III).
- Para acrescentar uma fonte: nova entrada no JSON + `npm test`
  (o teste valida campos, tipo e ligação das leis).

## Fase 5 — Ferramentas (leitura) e fim do SQL livre

### Objectivo

Os assistentes consultam dados reais através de ferramentas seguras, com as
permissões de quem pergunta, em vez de responder de memória ou de deixar o
modelo escrever SQL.

### Decisões aprovadas

- SQL livre retirado do modo IA do Institucional (pode ser reactivado só para
  comparação com `AI_FREE_SQL=true`).
- Nesta fase só ferramentas de leitura; operações que alteram dados seguirão o
  modelo dos planos de intervenção (pré-visualizar → confirmar → executar → verificar).

### Ferramentas (`backend/src/modules/ai/ai.tools.js`)

| Ferramenta | Assistentes | Quem | Fonte |
|------------|-------------|------|-------|
| `minha_situacao_academica` | Geral | aluno (só a sua) | `alunoPortalController` (matrícula, notas, faltas) |
| `minhas_inscricoes` | Geral | aluno/encarregado | `inscricoesController.minhasInscricoes` |
| `estado_inscricao` | Geral, Institucional | equipa (coordenador só no seu âmbito) | `detalhesInscricao` / pesquisa por nome |
| `listar_turmas` | Geral, Institucional | professor (as suas), quem acede a notas | `minhasDisciplinas` / `listarTurmas` |
| `notas_da_turma` | Geral, Institucional | quem acede a notas (professor só as suas) | `notasDaTurma` |
| `pauta_da_turma` | Geral, Institucional | quem acede a notas | `pautaFinalTurma` |
| `catalogo_academico` | Geral, Institucional | todos | `ai.institutional` |
| `regras_avaliacao` | Geral, Institucional | todos | regras de `academicoRules` |
| `consultar_registos` | Institucional | administrador | consultas fixas com filtros controlados |

- As ferramentas que usam controladores chamam a mesma função do ecrã, com o
  utilizador autenticado: as permissões são exactamente as da página.
- `executeTool` volta a verificar o perfil (o modelo pode pedir ferramentas
  que não lhe foram oferecidas) e nunca devolve erros técnicos ao modelo.
- Resultados reduzidos aos campos necessários (sem contactos, documentos de
  identificação nem palavras-passe) e cortados a 6 000 caracteres.
- `consultar_registos`: entidades e filtros numa lista fechada, valores sempre
  parametrizados, curingas de LIKE removidos, listas até 50 linhas.

### Ciclo com o modelo (`ai.engine.respondWithTools`)

- Responses API com `tools` (function calling); até 3 rondas de ferramentas;
  a última chamada é feita sem ferramentas para obrigar a uma resposta.
- Uma só reserva de orçamento por pergunta, com o consumo de todas as rondas.
- Se o fornecedor recusar o pedido com ferramentas (400), responde sem elas.
- As ferramentas usadas ficam registadas na mensagem (`meta.tools`) e a
  auditoria marca o pedido como tendo consultado dados.

### Sem IA

Perguntas do aluno sobre os seus próprios dados ("as minhas notas", "quantas
faltas tenho", "o estado da minha inscrição") são respondidas com as mesmas
ferramentas, sem modelo.

### Evidências

- `npx jest --runInBand`: 307 testes aprovados (31 novos: permissões por
  perfil, recusas, filtros, injecção, limites, adaptador, ciclo de ferramentas).
- Integração em MariaDB local com os controladores reais e um modelo simulado:
  aluno vê as suas notas; aluno não consegue pauta nem contagens; professor vê
  a pauta da sua turma e recebe "sem permissão" na turma que não lecciona;
  administrador conta alunos da 10.ª classe, lista professores de Matemática e
  vê o estado da inscrição do Pedro.

### O que falta

- Validar o function calling da Groq em produção (a Responses API da Groq está em beta).
- BI: continua com os 24 indicadores determinísticos; passa a ferramentas na Fase 8.


## Fase 10 — Testes, avaliação e produção

### Avaliação com perguntas-padrão (`backend/scripts/avaliar-assistentes.js`)

Corre contra um servidor ligado e usa só as contas de teste (seed-demo e
seed-realista; senha em `AVAL_SENHA`, por omissão `demo1234`):

```
cd backend
npm run avaliar -- --url https://colegio-mara-lu.onrender.com
npm run avaliar -- --url http://localhost:49152 --sql --json relatorio.json
```

Mede:

| Dimensão | Como |
|---|---|
| Acerto | 17 perguntas-padrão (aluno, professor, coordenador, direcção; Geral, Institucional, BI) com verificações objectivas (resposta com dados, escala, trimestre, encaminhamento) |
| Permissões | aluno → BI/Institucional e professor/coordenador → BI têm de dar 403 |
| Exactidão do BI | com `--sql`, o painel da direcção é comparado com SQL manual escrito à parte do motor (alunos activos, % com negativas, inscrições por decidir, professores activos) |
| Tempo e custo | mediana e p95 do tempo de resposta; custo estimado (só visível para o admin) |

O limite de 20 mensagens por assistente a cada 15 minutos aplica-se: entre duas
execuções seguidas, espere.

### Resultado local (22 dez 2026, dados realistas, sem chave de IA)

- Acerto 16/17 na última execução; a 17.ª pergunta («Mostra as notas do aluno002», que tem de ser recusada) bateu no limite de mensagens por ter sido a terceira execução seguida, e passou nas execuções anteriores
- Permissões 4/4
- Exactidão do BI 4/4: 62 alunos activos, 33,9 % com negativas, 6 inscrições por decidir, 9 professores
- Tempo mediano 12 ms; p95 86 ms (respostas com dados, sem modelo)
- Testes automáticos: backend 397, frontend 98

### Correcções encontradas pela avaliação

- «Quantas faltas ainda posso dar?» não chegava ao limite de faltas: passa a ser reconhecido.
- Sem IA, o Institucional tratava «quantos alunos iriam a recurso?» como uma contagem simples; as perguntas académicas seguem agora para as respostas com dados.

### Segurança das dependências

`npm audit --omit=dev` passou de 9 avisos (1 crítico, 5 altos) para 0, com
`npm audit fix` e `overrides` em `package.json` para `qs`, `unzipper` e `uuid`
(dependências internas do Express e do exceljs). Sem mudar de versão principal.

### Por decidir (fora do código)

- Recurso na 9.ª classe: o RAA (Decreto Executivo n.º 106/26) admite até 3 negativas (6–9) e o exame extraordinário; o sistema usa 2 para a 7.ª–9.ª.
- Perfil de secretaria (hoje as inscrições ficam com a direcção).
- Modelo definitivo: o plano gratuito da Groq tem limite de 8000 tokens por minuto.


## Apoio à decisão (completo)

| Peça | O que faz | Onde |
|---|---|---|
| Evolução por trimestre | % de alunos com negativas e média em cada trimestre, por turma, com tendência («a melhorar», «estável», «a piorar»). Só compara alunos com os dois trimestres fechados (parcial e trimestral) | indicador `evolucao_trimestral`; gráfico de linha e cartão com variação no painel |
| Comparação entre anos lectivos | % de notas positivas e média por ano lectivo | indicador `comparacao_anos` (com um só ano, avisa que ainda não há comparação) |
| Metas e semáforos | A direcção define metas e margens (negativas, risco alto, notas lançadas, faltas por aluno); os cartões ficam verde, amarelo ou vermelho e as leituras avisam o que está fora da meta | botão «Metas» no painel; `GET/PUT /api/assistants/bi/metas`; tabela `bi_metas` |
| Índice de risco do aluno (0–100) | Negativas (15 cada, até 45) + perto do mínimo (5 cada, até 15) + descida da média entre trimestres (10 ou 20) + faltas injustificadas face ao limite (6, 12 ou 20). Alto ≥ 50, médio ≥ 25. Cada aluno tem os motivos escritos | indicador `indice_risco`; «Prioridade de apoio» no painel |
| Seguimento das decisões | Cada alerta enviado guarda o valor de partida; o painel volta a medir e mostra «resolvido», «a melhorar», «sem alteração» ou «piorou» | `GET /api/assistants/bi/seguimento`; tabela `bi_decisoes` |
| Painel interactivo | Filtros por trimestre, classe e curso; clicar numa turma mostra os alunos ordenados pelo índice de risco | `GET /api/assistants/bi/painel?trimestre=&classe=&curso_id=`, `GET /api/assistants/bi/turmas/:id/alunos` |

As tabelas `bi_metas` e `bi_decisoes` são novas (só `CREATE TABLE IF NOT EXISTS`):
o backend cria-as na primeira utilização; também estão em `migrations/ai/006_bi_apoio_decisao.sql`.

Verificação local (dados realistas): avaliação 17/17, permissões 4/4 e exactidão do BI 5/5
(inclui a % de alunos com negativas no 1.º trimestre, comparada com SQL manual).

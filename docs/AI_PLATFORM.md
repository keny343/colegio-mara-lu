# Plataforma de Inteligência Institucional — estado das fases

Evolução dos três assistentes (Geral, Institucional e BI) para uma arquitectura
comum. Este documento regista o que foi feito em cada fase, com evidências, e
o que falta.

## Estado geral

| Fase | Descrição | Estado |
|------|-----------|--------|
| 1 | Auditoria técnica | Concluída (21 dez 2026) |
| 2 | Fundação de inteligência (motor, orçamento, erros, diagnóstico) | Implementada; motor em modo de demonstração (OpenAI por activar) |
| 3 | Memória e contexto | Implementada; falta migração em produção e teste com OpenAI |
| 4 | RAG e conhecimento | Base local de regras do sistema + legislação oficial (MED); ferramenta `pesquisar_regulamentos` |
| 5 | Ferramentas e autonomia | Ferramentas de leitura implementadas; SQL livre desligado; falta validação na Groq |
| 6 | Assistente Geral | Em curso: avaliação do aluno («estou bem?»), alunos em risco e provas por lançar para professor/coordenação/direcção, guia por perfil |
| 7 | Assistente Institucional | Disciplinas com mais negativas, projecção de recurso por turma, respostas por classe/turma |
| 8 | Assistente BI | Em curso: explicações de seguimento, linguagem simples, aviso de poucos dados, conversa livre com a ferramenta `calcular_indicador`; exportação Excel/PDF; indicadores institucionais (lançamento de notas, assiduidade por turma, evolução de inscrições) e painel da direcção no Dashboard |
| 9 | Integração | Dicas de encaminhamento entre assistentes (conforme o perfil) e memória do utilizador partilhada |
| 10 | Testes e produção | Por iniciar |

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

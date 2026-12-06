# Assistentes de IA — Colégio Mara e Lu

## Arquitectura

Três assistentes partilham autenticação, rate limit, orçamento, auditoria e histórico, mas têm responsabilidades distintas:

| Assistente | Rota | Autorização | Função |
|---|---|---|---|
| Geral | `POST /api/assistants/general/messages` | Utilizador autenticado | Orientação de utilização do sistema, adaptada ao perfil |
| Institucional | `POST /api/assistants/institutional/messages` | Admin | Dados e regras académicas (leitura) |
| BI | `POST /api/assistants/bi/messages` | Admin | Indicadores determinísticos + interpretação opcional |

UI administrativa: `/admin/assistentes-ia`.

## Fluxo frontend → backend

1. O utilizador envia `{ message, history, conversationId? }`.
2. O backend valida autenticação/autorização e rate limit (20 / 15 min).
3. A conversa é associada ao utilizador (`ai_conversations` / `ai_messages`).
4. O módulo do assistente processa a pergunta.
5. O pedido é registado em `ai_request_audit` (sem conteúdo da mensagem nem PII).
6. A resposta inclui `reply`, `mode`, `conversationId` e, no BI, `visuals`.

## Integração OpenAI

- Variáveis: `OPENAI_ENABLED=true`, `OPENAI_API_KEY`, `OPENAI_MODEL` (default `gpt-6-luna`), `AI_BUDGET_USD` (cap US$5).
- A chave nunca é exposta no frontend.
- Com OpenAI desactivada, o sistema usa modo de demonstração **identificado** (`mode: mock`) ou respostas determinísticas (`mode: deterministic` no BI).
- Não active a API automaticamente em produção sem autorização.

## Ligação analítica (Aiven)

Usada pelo Assistente Institucional (agente SQL) e pelo Assistente BI (métricas):

```
DB_ANALYTICS_HOST=
DB_ANALYTICS_PORT=
DB_ANALYTICS_USER=colegio_bi
DB_ANALYTICS_PASSWORD=
DB_ANALYTICS_SSL_CA=
```

Regras:

- Conta de leitura `colegio_bi` (SELECT em `defaultdb.*`).
- Contas `avnadmin` / `root` são rejeitadas.
- Sem fallback silencioso para `DB_HOST` / `DB_USER` da aplicação.
- Sem `DB_ANALYTICS_*` completas, o BI e as consultas dinâmicas institucionais não inventam números.

Ver também `INSTITUTIONAL_AI_DATABASE.md` e `ANALYTICS_GATEWAY.md`.

## Assistente Geral

- Usa `ai.systemGuide.js` com módulos por perfil (`aluno`, `professor`, `coordenador`, `admin`).
- Não revela funcionalidades de perfis superiores.
- Em mock, responde com orientações reais do portal (`/portal`, `/admin/...`).

## Assistente Institucional

- Agente admin: schema → plano SQL → validação read-only → execução → resposta.
- Validações: só SELECT, bloqueio DML/DDL/UNION/CTE, campos sensíveis, LIMIT ≤ 100, timeout 10s, EXPLAIN.
- Fallback: regras académicas + catálogo na BD da app quando OpenAI está off.

## Assistente BI

- Catálogo em `ai.metrics.js` com definição, fórmula, fonte e período.
- SQL determinístico no backend; a IA só interpreta resultados já calculados.
- Resposta pode incluir `visuals`: cartões, tabelas e gráficos (`bar` / `line` / `pie`).
- Distingue: alunos registados, alunos activos, matrículas por estado, inscrições, etc.

## Histórico

Tabelas criadas em runtime (não destrutivas):

- `ai_conversations` — por utilizador e assistente
- `ai_messages` — mensagens com `mode` e `status`

Endpoints:

- `GET /api/assistants/:assistant/conversations`
- `POST /api/assistants/:assistant/conversations`
- `GET /api/assistants/conversations/:id`
- `DELETE /api/assistants/conversations/:id`

## Orçamento

- `ai_usage_budget` + `ai_usage_reservations`
- Reserva antes da chamada; liquidação após sucesso ou falha incierta
- `GET /api/assistants/usage` inclui `byAssistant` (auditoria agregada)

## Auditoria

Tabela `ai_request_audit`: assistente, utilizador/perfil, estado, duração, tokens, custo, erros, uso analítico.

Não regista: palavras-passe, tokens, chaves API, texto das mensagens, SQL nem resultados com PII.

## Diagnóstico rápido

1. OpenAI off → respostas `mock` / `deterministic` esperadas.
2. BI sem números → verificar `DB_ANALYTICS_*` e conta `colegio_bi`.
3. 429 → rate limit ou orçamento esgotado.
4. 403 em institucional/BI → utilizador não é admin.
5. Histórico vazio após restart efémero → confirmar que a BD da app persiste (Render disk/DB).

## Limitações conhecidas

- OpenAI e analytics dependem de configuração manual externa.
- Taxa de “aprovação” no BI mede **notas positivas por lançamento**, não a decisão final de passagem de classe.
- Visualizações BI no histórico reaberto não reinserem gráficos completos (apenas meta resumida nas mensagens antigas), até se persistir `visuals` completos se necessário.
- Orçamento máximo desta fase: US$5.

## Guia rápido para administradores

1. Abrir `/admin/assistentes-ia`.
2. Escolher o assistente adequado.
3. Usar “Nova conversa” ou reabrir o histórico.
4. No BI, pedir indicadores concretos (“resumo executivo”, “alunos por curso”).
5. Confirmar o rótulo da resposta: Demonstração / Dados analíticos / Resposta IA.
6. Consultar o orçamento no cabeçalho da página.

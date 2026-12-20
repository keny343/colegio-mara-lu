# Assistentes de IA — Colégio Mara e Lu

## Arquitectura

Os três assistentes partilham autenticação, rate limit, orçamento, auditoria e histórico:

| Assistente | Rota | Autorização | Função |
|---|---|---|---|
| Geral | `POST /api/assistants/general/messages` | Qualquer utilizador autenticado | Orientação de utilização do sistema, adaptada ao perfil |
| Institucional | `POST /api/assistants/institutional/messages` | Admin | Regras académicas e contexto institucional em leitura |
| BI | `POST /api/assistants/bi/messages` | Admin | Indicadores determinísticos + interpretação opcional |

Interface do Assistente Geral: `/assistente` (todos os perfis autenticados).
Interface administrativa com os três assistentes: `/admin/assistentes-ia` (apenas admin).

## Fluxo frontend → backend

1. O utilizador envia `{ message, conversationId? }`.
2. O backend valida autenticação, autorização e rate limit (20 pedidos / 15 min).
3. O histórico é associado ao utilizador em `ai_conversations` e `ai_messages`.
4. O serviço correspondente processa a pergunta.
5. O pedido é registado em `ai_request_audit`, sem conteúdo da mensagem.
6. A reserva e a liquidação são registadas em `ai_usage_reservations` e `ai_usage_ledger`.

O histórico usado como contexto é carregado do servidor; mensagens de sistema ou papéis enviados pelo browser não são aceites como contexto. A recuperação e a reconstrução do histórico usam `sequence_id` (ordem de inserção), nunca UUID aleatórios para desempatar timestamps.

## Migração SQL

Migrações: `backend/migrations/ai/001_ai_assistants.sql` e `backend/migrations/ai/003_ai_message_sequence.sql`.

- Cria as seis tabelas necessárias se ainda não existirem.
- Cria a tabela de auditoria já com as colunas `model` e `reserved_usd`.
- Insere o orçamento inicial de US$5 apenas se o registo `id = 1` não existir.
- Não apaga nem substitui dados existentes. A migração `003` adiciona `sequence_id` auto-incremental a `ai_messages` para preservar a ordem exacta de inserção mesmo quando várias mensagens partilham o mesmo segundo em `created_at`.
- Executar `003_ai_message_sequence.sql` uma única vez depois da migração inicial. Não voltar a executar se a coluna `sequence_id` já existir.

## Integração OpenAI

Variáveis no backend (Render):

- `OPENAI_ENABLED=true`
- `OPENAI_API_KEY`
- `OPENAI_MODEL` (default `gpt-6-luna`)

A chave nunca é exposta no frontend. Com OpenAI desactivada, os assistentes usam modo de demonstração (`mock`) ou respostas determinísticas (`deterministic` no BI).

O modelo predefinido e os preços de orçamento devem ser revistos na documentação oficial antes de qualquer alteração. O limite financeiro efectivo é o valor da linha `id = 1` em `ai_usage_budget` (actualmente US$5, conforme validação na base de dados).

## Ligação analítica (Aiven)

Usada pelo Assistente BI e por funcionalidades institucionais que consultem dados analíticos:

```
DB_ANALYTICS_HOST=
DB_ANALYTICS_PORT=
DB_ANALYTICS_USER=colegio_bi
DB_ANALYTICS_PASSWORD=
DB_ANALYTICS_SSL_CA=
```

Regras:
- Conta de leitura `colegio_bi`.
- Contas administrativas como `avnadmin` / `root` são rejeitadas.
- Sem fallback silencioso para as credenciais da aplicação.
- Em produção, TLS com CA é obrigatório.
- Sem ligação analítica configurada, o BI não inventa números.

## Assistente Geral

- Usa `ai.systemGuide.js` com orientações por perfil (`aluno`, `professor`, `coordenador`, `admin`).
- Não revela funcionalidades de perfis superiores.
- Disponível em `/assistente` para todos os utilizadores autenticados.
- O backend mantém a autorização como controlo final.

## Assistente Institucional

- Usa `ai.service.js` e `ai.institutional.js`.
- O contexto dinâmico inclui cursos, disciplinas e configuração de avaliação, em consultas de leitura.
- Não expõe dados pessoais, notas individuais, matrículas, credenciais ou segredos.
- A função de compatibilidade `ai.institutional.agent.reply` encaminha para o serviço partilhado; não mantém um segundo fluxo de orçamento/histórico.

## Assistente BI

- Catálogo em `ai.metrics.js` com definição, fórmula, fonte e período.
- SQL determinístico no backend; a IA interpreta apenas resultados calculados.
- Distingue taxa de notas positivas de aprovação final de classe.
- A interpretação OpenAI é opcional; sem ela, o resultado determinístico continua disponível.

## Orçamento e auditoria

- `ai_usage_budget`: limite global e consumo confirmado.
- `ai_usage_reservations`: reserva antes de contactar a OpenAI.
- `ai_usage_ledger`: custo por assistente, utilizador e modelo, incluindo tokens e estado.
- `ai_request_audit`: resultado, duração, tokens, custo e erros, sem conteúdo da mensagem.

Cada reserva recebe o assistente, utilizador e modelo correctos. Quando a API devolve utilização, o custo e os tokens reais são liquidados. Se a utilização não estiver disponível, a reserva é liquidada conservadoramente como estimativa.

## Endpoints de histórico

- `GET /api/assistants/:assistant/conversations`
- `POST /api/assistants/:assistant/conversations`
- `GET /api/assistants/conversations/:id`
- `DELETE /api/assistants/conversations/:id`

## Diagnóstico

1. OpenAI desactivada → respostas `mock` / `deterministic` esperadas.
2. BI sem números → verificar `DB_ANALYTICS_*` e conta `colegio_bi`.
3. HTTP 429 → rate limit ou orçamento esgotado.
4. HTTP 403 em Institucional/BI → utilizador não é administrador.
5. Histórico vazio → confirmar a persistência da base de dados da aplicação.

## Limitações

- OpenAI e ligação analítica dependem de configuração manual externa.
- A taxa de notas positivas não equivale à decisão final de aprovação do aluno.
- Os gráficos BI antigos podem não ser totalmente reconstruídos se apenas tiver sido persistida meta resumida.

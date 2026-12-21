# Plataforma de Inteligência Institucional — estado das fases

Evolução dos três assistentes (Geral, Institucional e BI) para uma arquitectura
comum. Este documento regista o que foi feito em cada fase, com evidências, e
o que falta.

## Estado geral

| Fase | Descrição | Estado |
|------|-----------|--------|
| 1 | Auditoria técnica | Concluída (21 dez 2026) |
| 2 | Fundação de inteligência (motor, orçamento, erros, diagnóstico) | Implementada no código; falta validação em produção |
| 3 | Memória e contexto | Por iniciar |
| 4 | RAG e conhecimento | Por iniciar |
| 5 | Ferramentas e autonomia | Por iniciar |
| 6 | Assistente Geral | Por iniciar |
| 7 | Assistente Institucional | Por iniciar |
| 8 | Assistente BI | Por iniciar |
| 9 | Integração | Por iniciar |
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

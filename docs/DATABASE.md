# Database — Colégio Mara & Lu

## Engine

**TiDB Cloud** in production (MySQL-compatible; MySQL/MariaDB locally) via the `mysql2` pool in `backend/src/config/database.js`.
BI reads go through a second, read-only user (`backend/src/config/analyticsDatabase.js`). TiDB rule kept in code: no subqueries inside `JOIN … ON`.

## Schema sources

| Artifact | Role |
|----------|------|
| `backend/database.sql` | Canonical create script + baseline |
| `backend/setup_aiven.sql` | Cloud/Aiven-oriented reset helper |
| `backend/alter_table_usuarios.sql` | One-off column patch |
| `backend/src/utils/ensureSchema.js` | Boot-time idempotent columns (`token_version`, etc.) |
| `ensureIndexes.js`, `ensureNotasSchema.js`, … | Runtime safety for academic features |
| `backend/scripts/migrate-*.js` | Manual data migrations (grades model, etc.) |
| `backend/migrations/ai/*.sql` + `npm run migrate:ai` | Assistants, BI tables and the star-schema views (`bi_fact_*`, `bi_dim_*`) |
| `ensureGestaoSchema.js` | Grade audit trail, school calendar, term closing (created on first use) |

There is **no** Knex/Prisma migration runner. Schema evolution mixes SQL scripts + boot helpers — document intentional changes in PRs.

## Core entities

```text
usuarios
  ├── alunos
  │     └── inscricoes → series
  │           └── documentos
  ├── notificacoes / mensagens
  └── (staff roles)

cursos → disciplinas
turmas → matriculas → alunos
      → horarios
      → turma_professores
notas / faltas / justificacoes
  └── notas_historico (audit trail)
calendario_escolar · pauta_eventos (term closing)
materiais / planos_curriculares
ai_* (assistants) · bi_* (targets, alerts, decision snapshots)
bi_fact_* / bi_dim_* (read-only star-schema views)
```

### Users (`usuarios`)

- Roles: `aluno`, `admin`, `professor`, `coordenador`
- `ativo` gates access
- Coordinator scope: `curso_coordenado`, `nivel_coordenado`
- Auth hardening fields (e.g. `token_version`) ensured at boot

### Enrollments (`inscricoes`)

Statuses: `pendente` → `em_analise` → `aprovada` | `rejeitada` | `cancelada`

Approval typically links the student into a **turma** via matrícula flows.

### Academic

- **Séries / classes** with vacancy counters (`vagas_total`, `vagas_disponiveis`)
- **Turmas**, **disciplinas**, **horários**
- **Notas** by period codes used in Angola secondary model (e.g. 1PP / 1PT …)
- **Faltas** + justifications with attachments

## Integrity & concurrency

A grade and its audit row are written in one transaction; closed terms reject grade writes (409). The year transition creates next-year enrolments and closes the old ones in one transaction.

Some update endpoints accept `updated_at` for optimistic checks and return **409** on conflict — important for concurrent staff edits (enrollments, vacancies).

## Seeding / local setup

1. Create empty database
2. Run `backend/database.sql`
3. Copy `backend/.env.example` → `.env` and fill credentials
4. Start API (`npm run dev`) — boot helpers may apply additive columns

## Backups

Production MySQL (e.g. Aiven or host-managed) should have automated backups enabled outside this repo. Document restore runbooks in the hosting provider.

Related: [ARCHITECTURE.md](./ARCHITECTURE.md), UML drafts in `docs/diagrama_er.puml`.

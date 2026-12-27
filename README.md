# Colégio Mara & Lu

**School management platform with Business Intelligence and AI assistants** — Full Stack portfolio flagship and final-year project (TFC, Engenharia Informática, UMA).

React · Node.js/Express · TiDB/MySQL · JWT/RBAC · Groq LLM · Jest · Playwright · Vercel · Render

---

## Problem

Schools often manage enrollments, grades, absences, and family communication across spreadsheets, paper, and fragmented chats. That creates:

- Slow enrollment review
- Unclear vacancy control
- Weak audit of who changed what
- No single place for students/families to follow academic progress
- Decisions about struggling students made late, from scattered numbers

## Solution

A role-based web system that covers the full cycle:

**Public application → staff review → enrollment → academic year (grades, absences, materials, messaging) → term closing → next year**

On top of the operational data sits an analytical layer: dashboards, descriptive and diagnostic statistics,
what-if scenarios, impact measurement of decisions, an experimental risk model, and AI assistants that
answer questions with numbers computed by the system (the language model never writes SQL).

Built as a real product architecture (SPA + secured API + MySQL), not a classroom CRUD demo.

## Live demo

| Layer | URL |
|-------|-----|
| Frontend | https://colegio-mara-lu.vercel.app/ |
| Backend | https://colegio-mara-lu-backend.onrender.com |
| Health | https://colegio-mara-lu-backend.onrender.com/health |

> Render free tiers may cold-start; wait a few seconds on first request.

### Sign in and look around

The whole point of the system is that four people see four different things, so
there is an account for each. Password for all of them: **`demo1234`**.

| Role | Email | What it shows |
|------|-------|---------------|
| Direcção (admin) | `admin.demo@colegio.ao` | KPIs, one pending application to approve or reject, every class and user |
| Coordenação | `coordenador.demo@colegio.ao` | The same screens narrowed to the course and level in their scope |
| Professor | `professor.demo@colegio.ao` | Their four subjects, the class roster, grade entry and absences |
| Aluno | `aluno.demo@colegio.ao` | Joana's timetable, grade sheet with trimester averages, and her absences |

The demo carries a class with a full curriculum, a grade sheet with two of three
trimesters filled in, three absences (one justified) and an application waiting
for review — so no screen is empty, and the coordinator's narrower view is
visibly narrower than the admin's.

It is public, so treat it as a sandbox: anything can be edited or deleted by
anyone. `npm run seed:demo` in `backend/` puts it back. That script only writes
its own records, resets the four passwords, and returns the application to
pending; it never touches other data.

## Screenshots

The same demo data, seen from three roles.

**Direcção** — enrolment KPIs, status split, and vacancies per class and course.

![Admin dashboard: KPIs, the pending/approved split, and the vacancy table](./screenshots/03-dashboard.png)

An application waiting for review, with the guardian's contact beside the applicant.

![Enrolment management filtered to pending applications](./screenshots/06-inscricoes.png)

**Professor** — their classes with, per subject, who has grades, who does not, and how many absences.

![Professor panel: four subjects, grade coverage and absences per subject](./screenshots/07-professor.png)

**Aluno** — the class, the timetable, and a grade sheet with trimester and annual averages.

![Student portal: enrolment details, subjects, and the grade sheet](./screenshots/05-portal.png)

**Análise de dados** — absences × average (Pearson), classes compared with their grade level, and the subjects that concentrate failing grades.

![Data analysis: correlation between unjustified absences and student average](./screenshots/08-analise-dados.png)

**Ano lectivo** — term closing per class: a closed grade sheet locks its grades; only the administrator reopens, with a recorded reason.

![Academic year: closed and open grade sheets per class and term](./screenshots/09-ano-lectivo.png)

And the public side: the landing page and the enrolment form that starts the whole cycle.

![Landing page — Colégio Mara & Lu](./screenshots/01-landing.png)

![Public enrollment form](./screenshots/04-inscricao.png)

More capture notes: [`screenshots/README.md`](./screenshots/README.md)

## Architecture

```text
React (Vercel) ──HTTPS/REST──▶ Express API (Render) ──▶ TiDB Cloud (MySQL-compatible)
                                      │                     ▲
                                      │                     └── read-only analytics user (BI)
                                      ├──▶ Groq LLM (wording only; numbers come from the API)
                                      └──▶ File storage (Supabase)
```

Deep dive: [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)

## Features

| Area | Highlights |
|------|------------|
| **Auth & RBAC** | Admin, coordenador, professor, aluno — scoped coordinator access |
| **Enrollments** | Public form, document upload, status workflow, vacancy sync |
| **Academic** | Courses, subjects, classes, schedules, curriculum plans |
| **Grades** | Period model (1PP/1PT…), official Angolan pass/resit rules, grade sheets; every change needs a reason and is kept in an audit trail |
| **Academic year** | School calendar with grading deadlines, term closing (locks grades), year-end transition proposed from the final grade sheet |
| **Attendance** | Absences + justifications |
| **Comms** | Notifications + internal messages |
| **Dashboards** | Staff KPIs, charts, vacancy table, management panel with targets and at-risk students |
| **Data analysis** | Descriptive statistics, diagnostics (Pearson, z-scores), what-if scenarios, decision impact (difference-in-differences), experimental logistic model with cross-validation, star schema views |
| **AI assistants** | General, institutional and BI assistants; deterministic metric routing, alerts to teachers, intervention plans |

## Tech stack

**Frontend:** React 18, React Router, Axios, Recharts, Lucide, React Toastify, CRA  
**Backend:** Node.js, Express, mysql2, JWT, bcryptjs, Helmet, express-rate-limit, Multer, cookie-parser  
**Data / files:** TiDB Cloud (MySQL-compatible), Supabase storage  
**AI:** Groq (LLM for wording), metrics computed in the API  
**Tests:** Jest + Testing Library, Playwright  
**Deploy:** Vercel + Render  

## Security

- JWT in **httpOnly** cookies
- bcrypt password hashing + password policy
- Rate limiting (API, login, public enrollment)
- Per-account login lockout
- Helmet + CORS allowlist
- Upload type/size filters
- Secrets only via environment variables
- Grade audit trail and term locking (who changed what, when and why)
- BI queries through a read-only database user; the model picks from a closed list of metrics and never runs SQL

Details: [`docs/SECURITY.md`](./docs/SECURITY.md)

## Tests

```bash
cd frontend
npm test          # unit / component (137 tests)
npm run test:e2e  # Playwright (needs running stack)
npm run build     # production build

cd ../backend
npm test          # unit (548 tests, no DB required)
```

Guide: [`docs/TESTING.md`](./docs/TESTING.md)

## Documentation

| Doc | Topic |
|-----|--------|
| [ARCHITECTURE.md](./docs/ARCHITECTURE.md) | System design |
| [SECURITY.md](./docs/SECURITY.md) | Auth, RBAC, hardening |
| [API.md](./docs/API.md) | Endpoint map |
| [DATABASE.md](./docs/DATABASE.md) | Schema & evolution |
| [TESTING.md](./docs/TESTING.md) | Test strategy |
| [DEPLOYMENT.md](./docs/DEPLOYMENT.md) | Vercel / Render / env |
| [DECISIONS.md](./docs/DECISIONS.md) | ADRs |
| [AI_PLATFORM.md](./docs/AI_PLATFORM.md) | AI assistants |
| [BI_EVOLUCAO.md](./docs/BI_EVOLUCAO.md) | Business Intelligence and data analysis |
| [GESTAO_ANO_LECTIVO.md](./docs/GESTAO_ANO_LECTIVO.md) | Grade audit, calendar, term closing, year transition |
| [MANUAL_ASSISTENTES.md](./docs/MANUAL_ASSISTENTES.md) | Assistants user manual (pt) |
| [INSTALACAO.md](./INSTALACAO.md) | Local install |

## Quick start

```bash
# Database
# Create MySQL DB and run backend/database.sql

# Backend
cd backend
cp .env.example .env   # fill DB + JWT_SECRET
npm install
npm run dev            # http://localhost:49152

# Frontend
cd frontend
cp .env.example .env   # optional when using proxy
npm install
npm start              # http://localhost:3000
```

A fresh database has no users, and staff accounts are created by staff — there is
no open signup. `cd backend && npm run seed:demo` creates one account per role
(password `demo1234`) plus a class, a curriculum, a grade sheet and a pending
application, which is enough to click through every screen. Re-running it is
safe: each record is matched on its natural key.

Full checklist: [`INSTALACAO.md`](./INSTALACAO.md)

## Challenges & learnings

- Cross-origin auth between Vercel and Render (cookie `Secure` / `SameSite`)
- Coordinator scope vs global admin without leaking privileges
- Dense admin tables at 100% zoom without useless horizontal scroll
- Enrollment concurrency (`updated_at` / 409 conflicts)
- Keeping Design System tokens consistent across admin, professor, and portal
- Letting an LLM explain school data without letting it invent numbers or run SQL
- Honest evaluation of the risk model: it ranks well (AUC) but barely beats a simple rule, and the UI says so

## Technical decisions

See [`docs/DECISIONS.md`](./docs/DECISIONS.md) — cookie sessions, RBAC refresh, boot-time schema helpers, public enrollment without open signup.

## Roadmap

- [x] Backend automated test suite (unit: auth, RBAC, uploads, password policy)
- [x] Business Intelligence: management panel, targets, alerts, data analysis
- [x] AI assistants with deterministic metrics
- [x] Grade audit trail, school calendar, term closing, year transition
- [ ] OpenAPI / Swagger export
- [ ] Expand Playwright coverage (enrollment happy path)
- [ ] Observability (structured metrics dashboard)
- [ ] Optional admin 2FA

## Author

**Adnírcio Inocêncio** — Software / Full Stack Developer  
GitHub: [keny343](https://github.com/keny343)

---

Licensed for portfolio demonstration. Do not commit secrets. Use `.env` examples only.

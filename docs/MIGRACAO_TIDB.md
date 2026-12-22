# Migração da base de dados para o TiDB Cloud (gratuito)

O plano gratuito de MySQL do Aiven foi descontinuado a 21 de Dezembro de 2026.
O TiDB Cloud Starter é compatível com MySQL, tem um plano gratuito sem cartão
e funciona com o código actual (`mysql2`). Os dados de teste são recriados do
zero com `scripts/bootstrap-database.js`.

## 1. Criar o cluster

1. Criar conta em https://tidbcloud.com e um cluster **Starter** (gratuito).
2. Em **Connect**, escolher *General* e anotar: host, porta (4000), utilizador
   (tem a forma `<prefixo>.root`) e gerar a palavra-passe.

## 2. Criar a estrutura e os dados de demonstração (no teu computador)

No `backend/.env` local, apontar temporariamente para o TiDB:

```
DB_HOST=<host do TiDB>
DB_PORT=4000
DB_USER=<prefixo>.root
DB_PASSWORD=<palavra-passe>
DB_NAME=defaultdb
DB_SSL=true
```

Depois:

```
cd backend
npm run db:bootstrap -- --seed
```

O script recusa-se a correr se `usuarios` já tiver registos, porque recria as tabelas.
Se uma tentativa anterior deixou tabelas vazias, corre `npm run db:bootstrap -- --reset --seed`.
Todas as tabelas ficam em `utf8mb4_general_ci`, a collation da ligação do `mysql2`;
no TiDB, misturar collations dá "Illegal mix of collations".

## 3. Conta de leitura do BI (no SQL Editor do TiDB)

```sql
CREATE USER '<prefixo>.colegio_bi'@'%' IDENTIFIED BY '<palavra-passe forte>';
GRANT SELECT ON defaultdb.* TO '<prefixo>.colegio_bi'@'%';
```

O backend aceita `colegio_bi` com o prefixo do cluster; qualquer outra conta é recusada.

## 4. Variáveis no Render (serviço colegio-mara-lu-backend)

| Variável | Valor |
|----------|-------|
| `DB_HOST` | host do TiDB |
| `DB_PORT` | `4000` |
| `DB_USER` | `<prefixo>.root` |
| `DB_PASSWORD` | palavra-passe do root |
| `DB_NAME` | `defaultdb` |
| `DB_SSL` | `true` |
| `DB_ANALYTICS_HOST` | host do TiDB |
| `DB_ANALYTICS_PORT` | `4000` |
| `DB_ANALYTICS_USER` | `<prefixo>.colegio_bi` |
| `DB_ANALYTICS_PASSWORD` | palavra-passe do colegio_bi |
| `DB_ANALYTICS_SSL_CA` | certificado ISRG Root X1 (https://letsencrypt.org/certs/isrgrootx1.pem), em PEM |

## 5. Verificar

- `https://colegio-mara-lu.vercel.app/` — login com `admin.demo@colegio.ao` / `demo1234` (ou `DEMO_SENHA`).
- `https://colegio-mara-lu.vercel.app/api/assistants/bi/diagnostics` — `"status": "ok"`.

## Correcção incluída

`setup_aiven.sql`, `database.sql` e `migrate-academico.js` criavam
`turmas.turno` como `ENUM('manhã', …)`, mas o código grava `manha` (ver
`src/utils/turnos.js`). Numa base nova, isso fazia falhar o `seed-demo.js`.
O enum passa a ser `('manha','tarde','noite')`, como na base antiga.

## Validação feita

Base criada do zero em MariaDB 10.11 local com TLS: bootstrap completo,
login, Assistente Institucional (avaliação/recurso, contagens), BI (resumo
executivo, aproveitamento, melhores alunos) e diagnóstico BI `ok`.
Não foi testado num cluster TiDB real.

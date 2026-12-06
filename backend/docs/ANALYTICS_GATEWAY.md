# Gateway analítico de leitura — defaultdb

## Objectivo

Disponibilizar consultas analíticas pré-definidas ao backend do Colégio Mara e Lu.
O gateway analítico mantém endpoints de auditoria com consultas SELECT fixas. O Assistente Institucional tem um agente separado que pode receber um plano SQL proposto pelo modelo apenas no backend; esse plano é validado antes de ser executado pela mesma ligação MySQL read-only. O browser nunca envia SQL.

## Segurança

- Todas as rotas ficam sob /api/admin/analytics e exigem sessão normal de administrador.
- A ligação MySQL analítica usa credenciais próprias, diferentes das credenciais da aplicação.
- A ligação força a base de dados defaultdb e exige TLS com validação do certificado.
- Os endpoints de auditoria executam instruções SELECT fixas.
- O agente institucional valida as consultas SELECT propostas pelo modelo, restringindo-as às tabelas visíveis de defaultdb e bloqueando operações de escrita, campos sensíveis e esquemas internos.
- A conta MySQL tem apenas SELECT; não pode executar INSERT, UPDATE, DELETE, DDL ou GRANT.
- As amostras devolvem identificadores e notas, sem nomes, emails ou documentos.

## Criar o utilizador de leitura no Aiven

Executar no DBeaver com uma conta administrativa. Substituir a palavra-passe por um valor forte gerado localmente; nunca a guardar no repositório.

    CREATE USER IF NOT EXISTS 'colegio_bi'@'%'
    IDENTIFIED BY 'SUBSTITUIR_POR_UMA_PASSWORD_FORTE'
    REQUIRE SSL;

    GRANT SELECT ON defaultdb.* TO 'colegio_bi'@'%';

    SHOW GRANTS FOR 'colegio_bi'@'%';

Confirmar que o resultado concede apenas SELECT sobre defaultdb.*. Não conceder ALL PRIVILEGES, INSERT, UPDATE, DELETE, CREATE, ALTER ou DROP.

## Variáveis no Render

Configurar no serviço backend:

- DB_ANALYTICS_HOST: hostname do MySQL Aiven.
- DB_ANALYTICS_PORT: porta do MySQL Aiven.
- DB_ANALYTICS_USER: colegio_bi.
- DB_ANALYTICS_PASSWORD: palavra-passe criada para o utilizador de leitura.
- DB_ANALYTICS_SSL_CA: certificado CA do Aiven em formato PEM, com quebras de linha preservadas ou representadas por \n.

A base de dados é fixada no código como defaultdb. Não reutilizar DB_USER/DB_PASSWORD da aplicação.

## Endpoints

Todos exigem administrador autenticado:

- GET /api/admin/analytics/connection
- GET /api/admin/analytics/audit/periods
- GET /api/admin/analytics/audit/evaluation-config
- GET /api/admin/analytics/audit/sample-notes?limit=30

## Estado desta implementação

O gateway só fica operacional depois de configurar as variáveis no Render e criar o utilizador de leitura no Aiven. A criação desta branch não faz deploy nem altera a base de dados.

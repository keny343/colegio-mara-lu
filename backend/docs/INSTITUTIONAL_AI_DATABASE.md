# Assistente Institucional — consultas dinâmicas read-only

## Objectivo

O Assistente Institucional pode responder a perguntas de administradores consultando dinamicamente as tabelas da base de dados institucional. O modelo recebe apenas o esquema visível (tabelas, colunas não sensíveis e relações), propõe uma consulta SQL e o backend valida e executa essa consulta através da ligação analítica separada.

## Autorização

- `POST /api/assistants/institutional/messages` exige sessão autenticada com perfil `admin`.
- A autorização é verificada no backend por `adminMiddleware`; esconder o ecrã no frontend não é considerado controlo de acesso.
- Os outros perfis recebem HTTP 403.
- O Assistente BI mantém a sua própria rota e autorização.

## Ligação à base de dados

O agente reutiliza `backend/src/config/analyticsDatabase.js`. Não reutiliza o utilizador normal da aplicação.

Configurar no serviço backend do Render as variáveis já previstas em `backend/.env.example`:

- `DB_ANALYTICS_HOST`: hostname MySQL Aiven.
- `DB_ANALYTICS_PORT`: porta MySQL Aiven.
- `DB_ANALYTICS_USER`: utilizador dedicado de leitura, por exemplo `colegio_bi`.
- `DB_ANALYTICS_PASSWORD`: palavra-passe criada localmente para esse utilizador.
- `DB_ANALYTICS_SSL_CA`: certificado CA do Aiven em PEM.

A ligação força a base de dados `defaultdb` e exige TLS com validação do certificado.

Criar/verificar o utilizador no Aiven com uma conta administrativa no DBeaver. Substituir a palavra-passe por uma palavra-passe forte gerada localmente; não guardar o valor no repositório nem o enviar no chat:

```sql
CREATE USER IF NOT EXISTS 'colegio_bi'@'%'
IDENTIFIED BY 'SUBSTITUIR_POR_UMA_PASSWORD_FORTE'
REQUIRE SSL;

GRANT SELECT ON defaultdb.* TO 'colegio_bi'@'%';

SHOW GRANTS FOR 'colegio_bi'@'%';
```

Confirmar que o utilizador só tem `SELECT` em `defaultdb.*`. Não conceder `INSERT`, `UPDATE`, `DELETE`, `CREATE`, `ALTER`, `DROP`, `GRANT` ou `ALL PRIVILEGES`.

## Descoberta do esquema

O backend consulta `INFORMATION_SCHEMA.COLUMNS` e `INFORMATION_SCHEMA.KEY_COLUMN_USAGE` para descobrir as tabelas, colunas e chaves estrangeiras visíveis na base de dados. A descoberta é feita em tempo de execução, pelo que novas tabelas e colunas não sensíveis podem ser reconhecidas sem programar uma consulta específica.

Campos com nomes associados a palavras-passe, hashes, tokens, segredos, credenciais, chaves API ou chaves privadas são excluídos do esquema enviado ao modelo. Os mesmos padrões são rejeitados na validação SQL e removidos dos resultados antes da resposta.

## Ciclo de consulta

1. O administrador envia uma pergunta em linguagem natural.
2. O backend descobre o esquema permitido.
3. O modelo propõe uma única consulta SQL.
4. O backend valida que a instrução começa por `SELECT`, referencia apenas tabelas de `defaultdb`, não contém operações de escrita, comentários, múltiplas instruções ou campos sensíveis.
5. O backend executa `EXPLAIN` e, depois, a consulta através da ligação read-only.
6. O resultado é limitado a 100 linhas e enviado ao modelo para redigir uma resposta em português.
7. O consumo das duas chamadas ao modelo é reservado e contabilizado no orçamento de IA.

A conta MySQL read-only é a barreira de segurança final: mesmo que o modelo proponha SQL malicioso, a conta não deve ter privilégios para alterar dados ou esquema.

## Modo de demonstração

Com `OPENAI_ENABLED=false`, não há geração dinâmica de SQL por IA. O agente consegue efectuar contagens simples quando a ligação read-only está configurada; as restantes perguntas continuam a usar as respostas de demonstração já existentes. Para perguntas livres em linguagem natural, é necessário activar a API e configurar a chave em segredo no Render. Não activar a API nem adicionar uma chave sem autorização explícita.

## Limites e segurança

- Máximo de 100 linhas por consulta.
- Timeout de consulta definido no cliente MySQL.
- Sem SQL enviado directamente pelo browser: o SQL é produzido no backend e validado antes de execução.
- Sem acesso a esquemas internos do MySQL ou a outra base de dados.
- Não registar SQL, resultados, dados pessoais ou credenciais nos logs da aplicação.
- `store: false` é enviado nos pedidos à API. Ainda assim, antes de activar a API, a instituição deve aprovar o envio dos dados necessários à resposta ao fornecedor externo e rever as políticas de privacidade e retenção aplicáveis.
- O Assistente não deve inventar respostas quando a ligação, o esquema ou a consulta estiverem indisponíveis.

## Testes

Os testes do módulo cobrem descoberta de esquema, exclusão de campos sensíveis, validação de SQL, bloqueio de tabelas não autorizadas, limite de resultados, contagens simples e execução do fluxo de planeamento/resposta do agente.

# Planos de intervenção da Assistente BI

Esta funcionalidade permite preparar e executar um plano de regularização de avaliações em falta, sempre com autorização explícita de um administrador.

## Migração

Executar uma única vez na base de dados principal da aplicação (defaultdb), depois da migração 001_ai_assistants.sql:

- backend/migrations/ai/002_ai_interventions.sql

A migração é aditiva. Cria:
- ai_intervention_plans: estado, critérios, pré-visualização e verificações de cada plano;
- ai_intervention_tasks: tarefas agrupadas por turma, disciplina e código de avaliação;
- ai_intervention_audit: histórico das pré-visualizações, decisões, execução e verificação.

Não altera as tabelas notas, matriculas ou outras tabelas académicas.

## Fluxo administrativo

Todos os endpoints abaixo estão sob /api/assistants e exigem sessão autenticada de administrador (a mesma permissão do Assistente BI):

1. POST /bi/interventions/missing-assessments/preview — corpo: {"trimestre": 1}. Faz a leitura, cria um plano pending_approval e devolve a pré-visualização.
2. POST /bi/interventions/:planId/approve — corpo: {"confirmation":"AUTORIZO"}. Apenas regista a autorização; não envia notificações.
3. POST /bi/interventions/:planId/execute — corpo: {"confirmation":"EXECUTAR"}. Revalida o snapshot, cria as tarefas e envia notificações.
4. POST /bi/interventions/:planId/verify — compara as pendências actuais com o estado inicial e actualiza o progresso das tarefas.
5. GET /bi/interventions e GET /bi/interventions/:planId — listam planos, tarefas e histórico de auditoria.
6. POST /bi/interventions/:planId/reject — corpo: {"confirmation":"REJEITO"}. Rejeita um plano ainda não autorizado.

## Critérios e limites

- O administrador escolhe explicitamente o trimestre 1, 2 ou 3; não se presume qual é o trimestre actual.
- Só são analisadas matrículas activas do mesmo ano lectivo da turma.
- O currículo é considerado identificável quando a turma tem curso associado e existem disciplinas activas compatíveis com a classe/curso. Turmas sem esse mapeamento são excluídas e contabilizadas para revisão.
- A associação professor–turma–disciplina deve apontar para exactamente um professor activo. Zero ou múltiplas atribuições criam tarefa requires_review e não enviam notificação.
- A pré-visualização guarda um hash do conjunto de pendências e atribuições. Se os dados mudarem entre autorização e execução, o plano passa para stale e nenhuma notificação é enviada.
- A execução cria notificações ai_intervention e tarefas internas. Não insere, corrige nem apaga notas.
- O administrador pode verificar o progresso. A redução reportada é líquida por turma/disciplina/período; não identifica individualmente cada aluno nem demonstra causalidade.
- O limite actual é de 500 grupos de tarefa por plano.

## Verificações antes de produção

1. Instalar a migração na base de dados principal.
2. Confirmar que a tabela turma_professores tem as atribuições correctas e que os professores estão activos.
3. Testar primeiro com um trimestre e turmas de teste.
4. Confirmar que as notificações chegam apenas aos professores esperados.
5. Verificar os registos em ai_intervention_audit.
6. Não usar o fluxo como mecanismo para preencher notas automaticamente.


## Painel do professor

A versão actual acrescenta ao menu do professor a página “Tarefas de intervenção”:

- `GET /api/professor/intervention-tasks` — lista apenas as tarefas atribuídas ao ID do professor autenticado, de planos executados.
- `PATCH /api/professor/intervention-tasks/:taskId/start` — inicia a análise de uma tarefa atribuída e regista `task_started` na auditoria.

O endpoint usa `professorMiddleware`; a consulta também filtra `task.professor_id` pelo utilizador autenticado. Um professor não pode consultar nem iniciar tarefas de outro professor.

Estados das tarefas:
- `open`: por iniciar;
- `in_progress`: professor iniciou a análise;
- `requires_review`: atribuição docente ausente ou ambígua, apenas para revisão administrativa;
- `completed`: a verificação do administrador confirmou que não restam avaliações em falta no grupo.

O professor não dispõe de acção para concluir uma tarefa. Iniciar significa apenas assumir a análise; notas devem ser lançadas na área académica normal e só a verificação administrativa actualiza o estado para concluído.

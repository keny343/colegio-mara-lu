# Evolução do Assistente BI — relatório final (fases 1 a 6)

## Métricas que já existiam (28)

Contagens (alunos, activos, professores, cursos, disciplinas, turmas, matrículas, matrículas por estado, inscrições),
alunos por curso e por classe, melhores alunos por classe/trimestre, aproveitamento global, desempenho por turma,
desempenho por professor, taxa de notas positivas, média por disciplina, distribuição de faltas, desempenho por
trimestre, resumo executivo, diagnóstico integrado, lançamento de notas, evolução de inscrições, faltas por turma,
painel da direcção, evolução trimestral, comparação entre anos lectivos e índice de risco.

## Métricas corrigidas (Fase 2)

| Problema | Correcção |
|---|---|
| Resultados por trimestre incluíam matrículas não activas e turmas inactivas | Só matrículas activas em turmas activas |
| Disciplina do currículo sem nenhuma nota não contava como incompleta | A consulta parte do currículo da turma; só conta trimestres que a turma já começou |
| Professor = quem lançou as notas | Professor = atribuição real (`turma_professores`); com mais de um professor, não é atribuído |
| Notas fora da escala entravam nas médias | Ignoradas (0–10 até à 6.ª, 0–20 depois) e contadas à parte |
| «Professores analisados» contava grupos professor×trimestre | Conta professores |
| Duas definições de «negativa» com o mesmo nome | «Negativas na média actual» (sinal precoce) e «Aprovação nos trimestres fechados» (oficial) |
| «Assiduidade por turma» sem dados de presenças | Passa a «Faltas por turma» |
| «Melhor turma da 9.ª classe» mostrava alunos de outras classes | Nova métrica `ranking_turmas` com filtro de classe e trimestre |

## Novas métricas (Fases 3 e 4) — 18

**Académicas:** ranking de alunos (melhores, piores, mais negativas, mais positivas; top N; turma ou classe),
distribuição por número de negativas, alunos perto da positiva, alunos que melhoraram/pioraram e taxa de
recuperação, desempenho consistentemente baixo, evolução de um aluno (por nome, com a média da turma).
**Turmas:** ranking de turmas (turmas com menos de 5 alunos vão para o fim), completude das avaliações.
**Professores:** resumo por professor (turmas, tempos/semana, alunos, % negativos, média, notas em falta), cobertura docente.
**Faltas:** alunos com mais faltas (e evolução mensal), relação faltas × resultados (associação, não causa).
**Inscrições:** estados, classes, conversão em matrícula, tempo até à decisão (aproximado), pendentes mais antigas.
**Capacidade:** alunos por turma, turmas acima da média, alunos por professor.
**Qualidade dos dados:** 15 verificações (matrículas sem aluno, alunos com 2 matrículas activas, notas fora da escala ou repetidas, turmas sem professores ou sem alunos, possíveis duplicados, faltas com data futura…).
**Análise combinada:** turmas com pior desempenho e disciplinas que contribuem; professores com notas pendentes e turmas abaixo da média; diagnóstico geral da escola com prioridade, indicador, afectados e recomendação.

## Respostas (Fase 5)

O BI deixou de responder «Resultado do indicador X. Valores: …». Agora responde em linguagem natural
(sem IA, por isso funciona mesmo com a IA em pausa): resposta directa, pontos principais, recomendação,
período, registos considerados/excluídos, critério (sem SQL) e uma sugestão do passo seguinte — «sim» executa-a.
Cada resposta tem também uma versão falada curta (`speech`) para a voz.

## Pendente por falta de dados

- Finanças (propinas, pagamentos, despesas): não existem tabelas. Não implementado.
- Taxa real de assiduidade: não há registo de aulas dadas nem presenças.
- Comparações entre anos lectivos: a estrutura existe, mas só há dados de 2026.
- Lotação das turmas: não há capacidade máxima por turma (a «concentração» é relativa à média).
- Tempo de processamento das inscrições: aproximado (a data de actualização muda com qualquer edição).

## Ficheiros

Criados: `ai.metrics.extra.js`, `ai.metrics.composite.js`, `ai.bi.narrative.js` e os testes
`ai.metrics.fase2.test.js`, `ai.metrics.extra.test.js`, `ai.bi.narrative.test.js`.
Alterados: `ai.metrics.js`, `ai.metrics.institutional.js`, `ai.bi.js`, `ai.controller.js`, `ai.decision.js`,
`scripts/avaliar-assistentes.js`, páginas dos assistentes (voz usa a versão falada).
Base de dados: nenhuma alteração.

## Testes

- Backend: 468 testes, todos a passar (eram 422).
- Frontend: 115 testes, todos a passar.
- Avaliação local (`npm run avaliar -- --sql`, dados realistas): 26/26 perguntas certas, permissões 4/4, exactidão do BI 5/5.

## Limitações e próximos passos

- A interpretação continua por regras (agora muito mais amplas); perguntas muito diferentes passam pela IA (`calcular_indicador`).
- As consultas novas foram verificadas em MariaDB e pelo teste de compatibilidade TiDB (sem subconsultas no ON); falta confirmar em produção.
- Os dados de teste têm problemas reais que o BI agora detecta (faltas com data futura, turma «Outra 11B» sem professores nem alunos, disciplinas «Demo» sem professor na 10.ª INF-A).

## Fase final: resultado do ano, indicadores institucionais e monitorização automática

### Resultado final do ano (`resultados_finais`)

Transição e retenção por turma, classe ou curso, e por aluno quando a pergunta nomeia uma turma.
Usa a mesma função da pauta final (`utils/pautaFinal.js`, extraída do `academicoController`), por isso
o BI e o ecrã da pauta dão sempre o mesmo resultado: recurso, exame nacional, defesa e notas de recurso.
Quem tem notas por lançar fica «incompleto» e não conta como reprovado. A taxa de transição é calculada
só sobre quem já tem resultado.

Exemplos: «Quantos alunos transitam de classe?», «Resultado do ano da turma 7.ª A», «Resultados finais por curso».

### Indicadores institucionais

- `movimento_matriculas`: matrículas activas, transferidas, anuladas e concluídas; taxas de abandono e
  transferência por classe ou curso, e por ano lectivo quando há vários. O sistema não distingue abandono
  de anulação administrativa (dito na resposta).
- `comparacao_cursos`: por curso (e ensino geral): alunos, média oficial, alunos com negativas, faltas por aluno e transição.
- `ocupacao_vagas`: vagas por série, matrículas activas, ocupação e inscrições recebidas/aprovadas por mês.

### Monitorização automática (`ai.alerts.auto.js`)

O servidor verifica de hora a hora se já passou o intervalo (`BI_ALERTAS_AUTO_DIAS`, 7 dias por omissão; 0 desliga).
Quando passa, calcula o painel da direcção e avisa os administradores no sino com os indicadores a vermelho
(assinalando os que passaram a vermelho desde a verificação anterior) e com o número de alertas para professores
à espera de confirmação. Não envia nada a professores sem confirmação humana. A data da última verificação fica na
tabela `bi_alertas_auto` (criada automaticamente), por isso o adormecimento do Render não repete nem salta verificações.
No painel aparece o estado e o botão «Verificar agora».

### Testes desta fase

- Backend: 487 testes, todos a passar.
- Frontend: 117 testes, todos a passar.
- Avaliação local: 30/30 perguntas certas (4 novas), permissões 4/4, exactidão do BI 5/5.
- A pauta da 7.ª A pelo ecrã e pelo BI dá o mesmo resultado (5 transitam, 2 em recurso, 3 não transitam).

## Análise de dados avançada (página «Análise de dados», só administrador)

Cálculos em `backend/src/modules/ai/ai.analytics.js` (funções puras, testadas em `tests/modules/ai/ai.analytics.test.js`);
métricas em `ai.metrics.advanced.js`; impacto em `ai.impacto.js`. Endpoints: `GET /api/assistants/bi/analise/:tipo`
(`estatistica`, `diagnostico`, `previsao`, `modelo`), `POST /api/assistants/bi/analise/cenario`, `GET /api/assistants/bi/analise/impacto`.
O Assistente de BI responde às mesmas perguntas («desvio padrão», «e se os alunos com 2 negativas recuperassem?»,
«correlação entre faltas e médias», «probabilidade de negativa», «esquema em estrela», «os alertas melhoraram?»).

| Análise | O que calcula |
| --- | --- |
| Estatística descritiva | Média, mediana, desvio padrão amostral, quartis, intervalo interquartil, coeficiente de variação e distribuição por faixas (% da escala), no geral, por classe, turma e disciplina. Turma «heterogénea» = desvio ≥ 18 pp. |
| Diagnóstico | Correlação de Pearson entre faltas injustificadas e média (com teste t), média de quem tem e não tem faltas, turma face às outras turmas da mesma classe (diferença padronizada z, \|z\| ≥ 2 relevante) e quota de cada disciplina nas negativas. |
| Cenários | «E se»: alunos com até N negativas recuperam; X% dos alunos com negativas recupera; uma disciplina sobe X valores. Recalcula média, alunos com negativas, transição e recurso com `situacaoFinalAluno` (regra oficial do sistema). |
| Impacto das decisões | No envio de cada alerta de risco guarda-se a fotografia dos alunos abrangidos e dos restantes (`bi_decisoes_fotografia`). Compara-se depois a variação dos dois grupos (diferença das diferenças). É observacional: mostra tendência, não prova causa. |
| Previsão (experimental) | Regressão logística (descida do gradiente, L2, variáveis padronizadas) treinada com o trimestre anterior para prever «pelo menos uma negativa» no último trimestre fechado; validação cruzada em 5 dobras (exactidão, precisão, sensibilidade, F1, AUC) e comparação com a regra «quem teve negativa volta a ter». Aplica-se depois ao trimestre seguinte. As faltas não entram (não há datas de trimestre para evitar misturar futuro e passado). |
| Modelo analítico | Esquema em estrela em vistas de leitura (migração `007_bi_modelo_analitico.sql`): `bi_fact_avaliacao`, `bi_fact_assiduidade`, `bi_fact_matricula` e `bi_dim_aluno`, `bi_dim_turma`, `bi_dim_disciplina`, `bi_dim_tempo`; exemplo de cubo classe × trimestre. |

Produção: as vistas exigem correr `npm run migrate:ai` no backend (só cria vistas e uma tabela nova; não altera dados).
A tabela `bi_decisoes_fotografia` também é criada automaticamente no primeiro envio de alertas.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, BarChart3, Bot, GraduationCap, MessageSquarePlus, Plus, Send,
  Sparkles, User, AlertCircle, Trash2, ClipboardList, CheckCircle2,
  XCircle, RefreshCw, ShieldCheck, Clock3, Download,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import api from '../services/api';
import MarkdownText from '../components/MarkdownText';
import useVoiceChat from '../hooks/useVoiceChat';
import VoiceControls from '../components/VoiceControls';
import AssistantMemoryPanel from '../components/AssistantMemoryPanel';
import './AdminAssistentesIA.css';
import { CHART_COLORS, CHART_PRIMARY, CHART_POSITIVE } from '../theme/chartColors';
import { PageHeader } from '../components/ui';


const ASSISTANTS = [
  {
    id: 'general',
    label: 'Geral',
    title: 'Assistente geral',
    description: 'Ajuda a utilizar o sistema escolar: navegação, inscrição, notas e módulos do seu perfil.',
    icon: Sparkles,
    endpoint: '/assistants/general/messages',
    placeholder: 'Pergunte como utilizar o sistema...',
    suggestions: [
      'Como faço uma inscrição?',
      'Onde consulto as notas no portal?',
      'O que significa o erro 403?',
    ],
  },
  {
    id: 'institutional',
    label: 'Institucional',
    title: 'Assistente institucional',
    description: 'Consulta informação académica e institucional real, com acesso de leitura para administradores.',
    icon: GraduationCap,
    endpoint: '/assistants/institutional/messages',
    placeholder: 'Pergunte sobre dados e regras da instituição...',
    suggestions: [
      'Quantos alunos existem actualmente?',
      'Quais são os períodos académicos?',
      'Como funciona a avaliação?',
    ],
  },
  {
    id: 'bi',
    label: 'BI',
    title: 'Assistente de BI',
    description: 'Calcula indicadores e apresenta análises agregadas com base nos dados reais.',
    icon: BarChart3,
    endpoint: '/assistants/bi/messages',
    placeholder: 'Pergunte sobre indicadores e análises...',
    suggestions: [
      'Qual é o resumo executivo?',
      'Como estão distribuídos os alunos por curso?',
      'Qual é a taxa de aprovação?',
      'Investiga a situação geral do colégio e apresenta recomendações.',
    ],
  },
];

function makeWelcome(assistant) {
  return {
    id: `welcome-${assistant.id}`,
    role: 'assistant',
    content: `Olá! Sou o ${assistant.title}. ${assistant.description} Como posso ajudar?`,
    mode: 'local',
  };
}

const SERVER_MESSAGE_ID = /^[0-9a-f-]{36}$/i;

function previousQuestion(items, index) {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (items[i].role === 'user') return items[i].content || '';
  }
  return '';
}

// Descarrega o relatório (Excel/PDF) gerado no servidor a partir da resposta guardada.
function ExportButtons({ messageId }) {
  const [busy, setBusy] = useState('');
  const [exportError, setExportError] = useState('');
  if (!messageId || !SERVER_MESSAGE_ID.test(messageId)) return null;

  const download = async (format) => {
    setBusy(format);
    setExportError('');
    try {
      const response = await api.get(`/assistants/bi/messages/${messageId}/export`, {
        params: { format },
        responseType: 'blob',
      });
      const disposition = response.headers?.['content-disposition'] || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const url = window.URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = match ? match[1] : `relatorio-bi.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (requestError) {
      setExportError('Não foi possível preparar o ficheiro. Tente novamente.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="ai-export-actions">
      <button type="button" onClick={() => download('xlsx')} disabled={Boolean(busy)}>
        <Download size={13} /> {busy === 'xlsx' ? 'A preparar…' : 'Excel'}
      </button>
      <button type="button" onClick={() => download('pdf')} disabled={Boolean(busy)}>
        <Download size={13} /> {busy === 'pdf' ? 'A preparar…' : 'PDF'}
      </button>
      {exportError && <span className="ai-export-error">{exportError}</span>}
    </div>
  );
}

// Os botões só aparecem quando há algo que valha a pena guardar: uma tabela,
// um gráfico, vários valores, ou quando a pessoa pediu um relatório/ficheiro.
const FILE_REQUEST = /relat[oó]rio|ficheiro|arquivo|export|excel|pdf|imprim|descarreg|baix(ar|e)|download/i;

export function shouldOfferExport(visuals, question = '') {
  if (!visuals || !visuals.metric) return false;
  if (FILE_REQUEST.test(String(question))) return true;
  const hasTable = Array.isArray(visuals.table?.rows) && visuals.table.rows.length > 1;
  const hasChart = Array.isArray(visuals.chart?.data) && visuals.chart.data.length > 1;
  const manyCards = Array.isArray(visuals.cards) && visuals.cards.length >= 3;
  return hasTable || hasChart || manyCards;
}

function MessageVisuals({ visuals }) {
  if (!visuals) return null;

  return (
    <div className="ai-visuals">
      {visuals.metric && (
        <div className="ai-metric-meta">
          <strong>{visuals.metric.name}</strong>
          <span>{visuals.metric.period}</span>
          {visuals.generatedAt && (
            <span>Actualizado: {new Date(visuals.generatedAt).toLocaleString('pt-PT')}</span>
          )}
        </div>
      )}

      {Array.isArray(visuals.cards) && visuals.cards.length > 0 && (
        <div className="ai-metric-cards">
          {visuals.cards.map((card) => (
            <div className="ai-metric-card" key={`${card.label}-${card.value}`}>
              <span>{card.label}</span>
              <strong>{card.value}</strong>
            </div>
          ))}
        </div>
      )}

      {visuals.chart?.data?.length > 0 && (
        <div className="ai-chart-block">
          <h4>{visuals.chart.title}</h4>
          <ResponsiveContainer width="100%" height={220}>
            {visuals.chart.type === 'pie' ? (
              <PieChart>
                <Pie
                  data={visuals.chart.data}
                  dataKey={visuals.chart.dataKey || 'valor'}
                  nameKey={visuals.chart.nameKey || 'etiqueta'}
                  cx="50%"
                  cy="50%"
                  outerRadius={78}
                  label
                >
                  {visuals.chart.data.map((entry, index) => (
                    <Cell key={`${entry.etiqueta}-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            ) : visuals.chart.type === 'line' ? (
              <LineChart data={visuals.chart.data}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey={visuals.chart.nameKey || 'etiqueta'} />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey={visuals.chart.dataKey || 'valor'} stroke={CHART_POSITIVE} strokeWidth={2} />
              </LineChart>
            ) : (
              <BarChart data={visuals.chart.data}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey={visuals.chart.nameKey || 'etiqueta'} />
                <YAxis />
                <Tooltip />
                <Bar dataKey={visuals.chart.dataKey || 'valor'} fill={CHART_PRIMARY} />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}

      {visuals.table?.rows?.length > 0 && (
        <div className="ai-table-wrap">
          <table>
            <thead>
              <tr>
                {(visuals.table.columns || []).map((column) => (
                  <th key={column.key}>{column.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visuals.table.rows.map((row, index) => (
                <tr key={`row-${index}`}>
                  {(visuals.table.columns || []).map((column) => (
                    <td key={column.key}>{row[column.key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}


const INTERVENTION_STATUS = {
  pending_approval: 'Pendente de autorização',
  approved: 'Autorizado',
  executed: 'Executado',
  rejected: 'Rejeitado',
  stale: 'Dados alterados — requer nova análise',
};

function InterventionPlansPanel() {
  const [quarter, setQuarter] = useState('1');
  const [plans, setPlans] = useState([]);
  const [plan, setPlan] = useState(null);
  const [emptyPreview, setEmptyPreview] = useState(null);
  const [busy, setBusy] = useState('');
  const [panelError, setPanelError] = useState('');
  const [feedback, setFeedback] = useState('');

  const refreshPlans = useCallback(async (preferredId = null) => {
    const response = await api.get('/assistants/bi/interventions');
    const entries = response.data?.data || [];
    setPlans(entries);
    const selectedId = preferredId || plan?.id || entries[0]?.id;
    if (selectedId) {
      const detail = await api.get(`/assistants/bi/interventions/${selectedId}`);
      setPlan(detail.data?.data || null);
    } else {
      setPlan(null);
    }
  }, [plan?.id]);

  useEffect(() => {
    refreshPlans().catch((requestError) => {
      setPanelError(requestError.response?.data?.message || 'Não foi possível carregar os planos de intervenção.');
    });
  }, [refreshPlans]);

  const createPreview = async () => {
    setBusy('preview');
    setPanelError('');
    setFeedback('');
    setEmptyPreview(null);
    try {
      const response = await api.post('/assistants/bi/interventions/missing-assessments/preview', {
        trimestre: Number(quarter),
      });
      const data = response.data?.data;
      if (!data?.plan) {
        setPlan(null);
        setEmptyPreview(data?.preview || null);
        setFeedback('A análise terminou. Não foram encontradas avaliações em falta no currículo que pôde ser validado.');
      } else {
        setPlan(data.plan);
        setEmptyPreview(null);
        setFeedback('Pré-visualização criada. Nenhuma notificação foi enviada nem qualquer nota foi alterada.');
        await refreshPlans(data.plan.id);
      }
    } catch (requestError) {
      setPanelError(requestError.response?.data?.message || 'Não foi possível preparar a pré-visualização.');
    } finally {
      setBusy('');
    }
  };

  const runAction = async (action, confirmation, prompt) => {
    if (!plan?.id || !window.confirm(prompt)) return;
    setBusy(action);
    setPanelError('');
    setFeedback('');
    try {
      const response = await api.post(
        `/assistants/bi/interventions/${plan.id}/${action}`,
        confirmation ? { confirmation } : {}
      );
      const updated = response.data?.data;
      if (updated) setPlan(updated);
      await refreshPlans(plan.id);
      const messages = {
        approve: 'Plano autorizado. Ainda não foram enviadas notificações.',
        reject: 'Plano rejeitado. Nenhuma tarefa foi criada.',
        execute: 'Execução concluída. As tarefas foram registadas e as notificações previstas foram enviadas.',
      };
      setFeedback(messages[action] || 'Operação concluída.');
    } catch (requestError) {
      if (requestError.response?.data?.data?.status === 'stale') {
        setPlan(requestError.response.data.data);
        refreshPlans(plan.id).catch(() => {});
      }
      setPanelError(requestError.response?.data?.message || 'Não foi possível executar a operação.');
    } finally {
      setBusy('');
    }
  };

  const verify = async () => {
    if (!plan?.id) return;
    setBusy('verify');
    setPanelError('');
    setFeedback('');
    try {
      const response = await api.post(`/assistants/bi/interventions/${plan.id}/verify`);
      setPlan(response.data?.data || null);
      await refreshPlans(plan.id);
      setFeedback('Verificação concluída. Consulte a redução líquida das pendências e as tarefas ainda abertas.');
    } catch (requestError) {
      setPanelError(requestError.response?.data?.message || 'Não foi possível verificar o resultado.');
    } finally {
      setBusy('');
    }
  };

  const selectPlan = async (id) => {
    if (!id) return;
    setBusy('load');
    setPanelError('');
    try {
      const response = await api.get(`/assistants/bi/interventions/${id}`);
      setPlan(response.data?.data || null);
      setEmptyPreview(null);
    } catch (requestError) {
      setPanelError(requestError.response?.data?.message || 'Não foi possível abrir o plano.');
    } finally {
      setBusy('');
    }
  };

  const taskRows = plan?.tasks?.length
    ? plan.tasks
    : (plan?.preview?.groups || []);
  const status = plan ? (INTERVENTION_STATUS[plan.status] || plan.status) : '';

  return (
    <section className="ai-intervention-panel" aria-labelledby="ai-intervention-title">
      <div className="ai-intervention-heading">
        <div>
          <div className="ai-eyebrow"><ClipboardList size={15} /> GESTÃO ASSISTIDA</div>
          <h2 id="ai-intervention-title">Planos de intervenção</h2>
          <p>Transforma problemas detectados em tarefas controladas, com pré-visualização, autorização e auditoria.</p>
        </div>
        <div className="ai-intervention-secure"><ShieldCheck size={16} /> Apenas administrador</div>
      </div>

      <div className="ai-intervention-toolbar">
        <label>
          <span>Trimestre a analisar</span>
          <select value={quarter} onChange={(event) => setQuarter(event.target.value)} disabled={Boolean(busy)}>
            <option value="1">1.º trimestre</option>
            <option value="2">2.º trimestre</option>
            <option value="3">3.º trimestre</option>
          </select>
        </label>
        <button type="button" onClick={createPreview} disabled={Boolean(busy)}>
          {busy === 'preview' ? <Activity size={16} className="ai-spin" /> : <ClipboardList size={16} />}
          Analisar avaliações em falta
        </button>
        <button type="button" className="ai-intervention-refresh" onClick={() => refreshPlans().catch(() => setPanelError('Não foi possível actualizar os planos.'))} disabled={Boolean(busy)} aria-label="Actualizar planos">
          <RefreshCw size={16} />
        </button>
      </div>

      {plans.length > 0 && (
        <label className="ai-intervention-history">
          <span>Planos anteriores</span>
          <select value={plan?.id || ''} onChange={(event) => selectPlan(event.target.value)} disabled={Boolean(busy)}>
            {plans.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {new Date(entry.createdAt).toLocaleString('pt-PT')} · {entry.trimestre}.º trimestre · {INTERVENTION_STATUS[entry.status] || entry.status}
              </option>
            ))}
          </select>
        </label>
      )}

      {panelError && <div className="ai-intervention-alert error" role="alert"><AlertCircle size={15} />{panelError}</div>}
      {feedback && <div className="ai-intervention-alert success" role="status"><CheckCircle2 size={15} />{feedback}</div>}

      {emptyPreview && (
        <div className="ai-intervention-empty">
          <CheckCircle2 size={18} />
          <div>
            <strong>Sem pendências identificadas</strong>
            <p>Turmas excluídas por currículo não verificável: {emptyPreview.summary?.excludedTurmas ?? 0}. Confirme estas configurações antes de concluir que não existem avaliações em falta.</p>
          </div>
        </div>
      )}

      {plan && (
        <div className="ai-intervention-detail">
          <div className="ai-intervention-plan-title">
            <div>
              <strong>Plano de regularização — {plan.trimestre}.º trimestre</strong>
              <span>Criado em {plan.createdAt ? new Date(plan.createdAt).toLocaleString('pt-PT') : '—'}</span>
            </div>
            <span className={`ai-intervention-status ${plan.status}`}>{status}</span>
          </div>

          <div className="ai-intervention-summary">
            <div><strong>{plan.summary?.missingAssessments ?? 0}</strong><span>Avaliações em falta</span></div>
            <div><strong>{plan.summary?.taskCount ?? 0}</strong><span>Tarefas propostas</span></div>
            <div><strong>{plan.summary?.teachersToNotify ?? 0}</strong><span>Professores a notificar</span></div>
            <div><strong>{plan.summary?.tasksRequiringReview ?? 0}</strong><span>Grupos para revisão</span></div>
          </div>

          <div className="ai-intervention-caveat">
            <AlertCircle size={16} />
            <p>Este plano não cria nem altera notas. Só notifica professores activos com atribuição inequívoca. Atribuições ausentes ou duplicadas ficam para revisão administrativa. Turmas excluídas por currículo não verificável: {plan.summary?.excludedTurmas ?? 0}.</p>
          </div>

          <div className="ai-intervention-table-wrap">
            <table className="ai-intervention-table">
              <thead>
                <tr>
                  <th>Turma</th>
                  <th>Disciplina</th>
                  <th>Período</th>
                  <th>Pendências</th>
                  <th>Responsável</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {taskRows.map((task, index) => (
                  <tr key={task.id || `${task.turma_id}-${task.disciplina_id}-${task.periodo_code}-${index}`}>
                    <td>{task.turma || task.classe_label || task.turma_id}</td>
                    <td>{task.disciplina}</td>
                    <td>{task.periodo_code}</td>
                    <td>{task.pending_students ?? task.initial_pending_students}</td>
                    <td>{task.professor || (task.professor_count > 1 ? 'Vários — rever' : 'Não atribuído — rever')}</td>
                    <td>{task.status === 'completed' ? 'Concluída' : task.status === 'requires_review' ? 'Requer revisão' : task.status === 'open' ? 'Aberta' : 'Proposta'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {plan.verification && (
            <div className="ai-intervention-verification">
              <strong><CheckCircle2 size={16} /> Verificação posterior</strong>
              <div>Registos inicialmente pendentes: {plan.verification.baselinePendingAssessments}</div>
              <div>Pendências actuais nos grupos do plano: {plan.verification.remainingPendingAssessmentsInPlannedGroups}</div>
              <div>Redução líquida observada: {plan.verification.netReduction}</div>
              <div>Novos grupos com pendências: {plan.verification.newPendingGroups}</div>
              <small>{plan.verification.note}</small>
            </div>
          )}

          <div className="ai-intervention-actions">
            {plan.status === 'pending_approval' && (
              <>
                <button type="button" className="danger" onClick={() => runAction('reject', 'REJEITO', 'Rejeitar este plano? Nenhuma tarefa será criada.')} disabled={Boolean(busy)}>
                  <XCircle size={16} /> Rejeitar
                </button>
                <button type="button" onClick={() => runAction('approve', 'AUTORIZO', 'Autoriza este plano? A autorização não envia ainda as notificações.')} disabled={Boolean(busy)}>
                  <ShieldCheck size={16} /> Autorizar plano
                </button>
              </>
            )}
            {plan.status === 'approved' && (
              <button type="button" onClick={() => runAction('execute', 'EXECUTAR', 'Executar o plano autorizado? Serão criadas tarefas e notificações para professores identificados. As notas não serão alteradas.')} disabled={Boolean(busy)}>
                {busy === 'execute' ? <Activity size={16} className="ai-spin" /> : <CheckCircle2 size={16} />}
                Executar plano
              </button>
            )}
            {plan.status === 'executed' && (
              <button type="button" onClick={verify} disabled={Boolean(busy)}>
                {busy === 'verify' ? <Activity size={16} className="ai-spin" /> : <RefreshCw size={16} />}
                Verificar pendências
              </button>
            )}
            {busy && <span className="ai-intervention-working"><Activity size={14} className="ai-spin" /> A processar...</span>}
          </div>

          {plan.audit?.length > 0 && (
            <div className="ai-intervention-audit">
              <strong><Clock3 size={15} /> Histórico de auditoria</strong>
              {plan.audit.map((entry) => (
                <div key={entry.id}>
                  <span>{entry.action}</span>
                  <small>{new Date(entry.created_at).toLocaleString('pt-PT')} · Administrador #{entry.actor_id}</small>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}


export default function AdminAssistentesIA() {
  const [activeAssistant, setActiveAssistant] = useState('general');
  const [painelAberto, setPainelAberto] = useState(false);
  const [conversations, setConversations] = useState(() =>
    Object.fromEntries(ASSISTANTS.map((assistant) => [assistant.id, [makeWelcome(assistant)]]))
  );
  const [conversationIds, setConversationIds] = useState(() =>
    Object.fromEntries(ASSISTANTS.map((assistant) => [assistant.id, null]))
  );
  const [historyLists, setHistoryLists] = useState(() =>
    Object.fromEntries(ASSISTANTS.map((assistant) => [assistant.id, []]))
  );
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [budget, setBudget] = useState(null);
  const [memoryVersion, setMemoryVersion] = useState(0);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const sendMessageRef = useRef(() => {});

  const assistant = ASSISTANTS.find((item) => item.id === activeAssistant) || ASSISTANTS[0];
  const conversation = conversations[activeAssistant] || [];
  const activeConversationId = conversationIds[activeAssistant];
  const historyList = historyLists[activeAssistant] || [];

  const refreshBudget = useCallback(() => {
    api.get('/assistants/usage')
      .then((response) => setBudget(response.data?.data || null))
      .catch(() => setBudget(null));
  }, []);

  const refreshHistory = useCallback((assistantId) => {
    api.get(`/assistants/${assistantId}/conversations`)
      .then((response) => {
        setHistoryLists((current) => ({
          ...current,
          [assistantId]: response.data?.data || [],
        }));
      })
      .catch(() => {
        setHistoryLists((current) => ({ ...current, [assistantId]: [] }));
      });
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [conversation, sending]);

  useEffect(() => {
    refreshBudget();
  }, [refreshBudget]);

  useEffect(() => {
    refreshHistory(activeAssistant);
  }, [activeAssistant, refreshHistory]);

  const updateConversation = (assistantId, updater) => {
    setConversations((current) => ({
      ...current,
      [assistantId]: updater(current[assistantId] || []),
    }));
  };

  const startNewConversation = () => {
    if (sending) return;
    setConversationIds((current) => ({ ...current, [activeAssistant]: null }));
    setConversations((current) => ({
      ...current,
      [activeAssistant]: [makeWelcome(assistant)],
    }));
    setError('');
  };

  const loadConversation = async (conversationId) => {
    if (sending) return;
    try {
      const response = await api.get(`/assistants/conversations/${conversationId}`);
      const data = response.data?.data;
      if (!data) throw new Error('Conversa inválida.');

      const messages = (data.messages || []).map((item) => ({
        id: item.id,
        role: item.role,
        content: item.content,
        mode: item.mode || (item.role === 'assistant' ? 'unknown' : undefined),
        visuals: item.meta?.visuals || null,
      }));

      setConversationIds((current) => ({ ...current, [activeAssistant]: data.id }));
      setConversations((current) => ({
        ...current,
        [activeAssistant]: messages.length ? messages : [makeWelcome(assistant)],
      }));
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível abrir a conversa.');
    }
  };

  const deleteHistoryItem = async (conversationId) => {
    try {
      await api.delete(`/assistants/conversations/${conversationId}`);
      if (activeConversationId === conversationId) startNewConversation();
      refreshHistory(activeAssistant);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível eliminar a conversa.');
    }
  };

  const voice = useVoiceChat({
    disabled: sending,
    onInterim: (text) => setMessage(text.slice(0, 4000)),
    onFinal: (text) => sendMessageRef.current(null, text),
  });

  const sendMessage = async (event, spoken) => {
    if (event && event.preventDefault) event.preventDefault();
    const cleanMessage = (typeof spoken === 'string' ? spoken : message).trim();
    if (!cleanMessage || sending) return;

    setError('');
    setMessage('');
    updateConversation(activeAssistant, (items) => [
      ...items,
      { id: `user-${Date.now()}`, role: 'user', content: cleanMessage },
    ]);
    setSending(true);

    try {
      const history = conversation
        .filter((item) =>
          (item.role === 'user' || item.role === 'assistant') &&
          item.mode !== 'local' &&
          item.mode !== 'error'
        )
        .slice(-10)
        .map((item) => ({ role: item.role, content: item.content }));

      const response = await api.post(assistant.endpoint, {
        message: cleanMessage,
        history,
        conversationId: activeConversationId || undefined,
      });
      const data = response.data?.data;
      if (!data || typeof data.reply !== 'string') {
        throw new Error('O servidor devolveu uma resposta inválida.');
      }

      if (data.conversationId) {
        setConversationIds((current) => ({
          ...current,
          [activeAssistant]: data.conversationId,
        }));
      }

      updateConversation(activeAssistant, (items) => [
        ...items,
        {
          id: data.messageId || `assistant-${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          mode: data.mode || 'unknown',
          visuals: data.visuals || null,
        },
      ]);
      voice.onAssistantReply(data.speech || data.reply);
      if (data.mode === 'memory') setMemoryVersion((value) => value + 1);
      refreshBudget();
      refreshHistory(activeAssistant);
    } catch (requestError) {
      const status = requestError.response?.status;
      const messageFromServer = requestError.response?.data?.message;
      const readableError = status === 429
        ? messageFromServer || 'Atingiu o limite temporário de mensagens. Aguarde alguns minutos e tente novamente.'
        : messageFromServer || requestError.message || 'Não foi possível contactar o assistente.';
      setError(readableError);
      updateConversation(activeAssistant, (items) => [
        ...items,
        {
          id: `error-${Date.now()}`,
          role: 'assistant',
          content: `Não consegui processar esta mensagem. ${readableError}`,
          mode: 'error',
        },
      ]);
      const recoveredId = requestError.response?.data?.conversationId;
      if (recoveredId) {
        setConversationIds((current) => ({ ...current, [activeAssistant]: recoveredId }));
      }
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  sendMessageRef.current = sendMessage;
  const handleComposerKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  };

  const chooseAssistant = (id) => {
    if (sending) return;
    setActiveAssistant(id);
    setError('');
  };

  const modeLabel = (mode) => {
    if (mode === 'mock') return { text: 'Modo de demonstração', className: '' };
    if (mode === 'openai') return { text: 'Resposta IA', className: 'live' };
    if (mode === 'deterministic') return { text: 'Dados analíticos', className: 'live' };
    if (mode === 'memory') return { text: 'Memória', className: '' };
    if (mode === 'data') return { text: 'Dados do sistema', className: 'live' };
    if (mode === 'limit') return { text: 'IA em pausa', className: '' };
    return null;
  };

  return (
    <section className="ai-page">
      <PageHeader
        eyebrow={<><Sparkles size={15} /> Inteligência artificial</>}
        title="Assistentes IA"
        subtitle="Três assistentes com finalidades distintas: utilização do sistema, informação institucional e análise BI."
        actions={(
        <div className="ai-header-status">
          <div className="ai-status"><span /> Ambiente protegido</div>
          {budget && (
            <div className="ai-budget-status" title="Consumo registado no orçamento da IA">
              Orçamento: US$ {Number(budget.spentUsd || 0).toFixed(4)} / US$ {Number(budget.budgetUsd || 0).toFixed(2)}
            </div>
          )}
        </div>
        )}
      />

      <div className="ai-workspace">
        <aside className={`ai-assistant-panel${painelAberto ? ' ai-panel-open' : ''}`} aria-label="Seleccionar assistente">
          <div className="ai-panel-heading">
            <span>ASSISTENTES</span>
            <span className="ai-count">03</span>
          </div>
          <div className="ai-assistant-list">
            {ASSISTANTS.map((item) => {
              const Icon = item.icon;
              const selected = item.id === activeAssistant;
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`ai-assistant-option ${selected ? 'selected' : ''}`}
                  onClick={() => chooseAssistant(item.id)}
                  aria-pressed={selected}
                >
                  <span className={`ai-assistant-icon ${item.id}`}><Icon size={19} /></span>
                  <span className="ai-assistant-option-copy">
                    <strong>{item.title}</strong>
                    <small>{item.description}</small>
                  </span>
                  <span className="ai-option-indicator" />
                </button>
              );
            })}
          </div>

          {/* No telemóvel o histórico e a memória ficam recolhidos para o chat aparecer logo. */}
          <button
            type="button"
            className="ai-panel-toggle"
            onClick={() => setPainelAberto((v) => !v)}
            aria-expanded={painelAberto}
          >
            {painelAberto ? 'Esconder histórico e memória' : `Histórico e memória${historyList.length ? ` (${historyList.length})` : ''}`}
          </button>

          <div className="ai-history-block">
            <div className="ai-panel-heading">
              <span>HISTÓRICO</span>
              <button type="button" className="ai-new-chat" onClick={startNewConversation} disabled={sending}>
                <Plus size={14} /> Nova
              </button>
            </div>
            <div className="ai-history-list">
              {historyList.length === 0 && (
                <p className="ai-history-empty">Ainda não há conversas guardadas neste assistente.</p>
              )}
              {historyList.map((item) => (
                <div
                  key={item.id}
                  className={`ai-history-item ${activeConversationId === item.id ? 'active' : ''}`}
                >
                  <button type="button" onClick={() => { setPainelAberto(false); loadConversation(item.id); }} disabled={sending}>
                    <MessageSquarePlus size={14} />
                    <span>{item.title}</span>
                  </button>
                  <button
                    type="button"
                    className="ai-history-delete"
                    aria-label="Eliminar conversa"
                    onClick={() => deleteHistoryItem(item.id)}
                    disabled={sending}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <AssistantMemoryPanel
            key={activeAssistant}
            assistant={activeAssistant}
            refreshKey={memoryVersion}
            disabled={sending}
          />

          <div className="ai-panel-note">
            <AlertCircle size={16} />
            <p>As respostas dependem dos serviços ligados a cada assistente. O modo de demonstração nunca inventa dados institucionais ou indicadores.</p>
          </div>
        </aside>

        <section className="ai-chat-panel" aria-label={assistant.title}>
          <div className="ai-chat-header">
            <div className={`ai-chat-avatar ${assistant.id}`}>
              {React.createElement(assistant.icon, { size: 21 })}
            </div>
            <div className="ai-chat-heading">
              <h2>{assistant.title}</h2>
              <p>{assistant.description}</p>
            </div>
            <button type="button" className="ai-clear-button" onClick={startNewConversation} disabled={sending}>
              Nova conversa
            </button>
          </div>

          <div className="ai-messages" aria-live="polite">
            {conversation.map((item, index) => {
              const label = modeLabel(item.mode);
              return (
                <article className={`ai-message ${item.role}`} key={item.id}>
                  <div className="ai-message-avatar">
                    {item.role === 'user' ? <User size={16} /> : <Bot size={17} />}
                  </div>
                  <div className="ai-message-content">
                    <div className="ai-message-author">{item.role === 'user' ? 'Administrador' : assistant.title}</div>
                    {item.role === 'assistant' ? <MarkdownText text={item.content} /> : <p>{item.content}</p>}
                    <MessageVisuals visuals={item.visuals} />
                    {label && <span className={`ai-mode-label ${label.className}`}>{label.text}</span>}
                    {item.role === 'assistant' && shouldOfferExport(item.visuals, previousQuestion(conversation, index)) && (
                      <ExportButtons messageId={item.id} />
                    )}
                  </div>
                </article>
              );
            })}
            {conversation.length <= 1 && !sending && (
              <div className="ai-suggestions ai-suggestions--inicio">
                <span>Comece por uma destas perguntas</span>
                <div>
                  {assistant.suggestions.map((suggestion) => (
                    <button type="button" key={suggestion} onClick={() => setMessage(suggestion)}>
                      {suggestion}
                    </button>
                  ))}
                </div>
                <p className="ai-suggestions-nota">Carregue numa pergunta para a colocar na caixa de texto; pode editá-la antes de enviar.</p>
              </div>
            )}
            {sending && (
              <article className="ai-message assistant">
                <div className="ai-message-avatar"><Bot size={17} /></div>
                <div className="ai-message-content">
                  <div className="ai-message-author">{assistant.title}</div>
                  <div className="ai-typing"><span /><span /><span /> A preparar resposta...</div>
                </div>
              </article>
            )}
            <div ref={messagesEndRef} />
          </div>


          {error && <div className="ai-error" role="alert"><AlertCircle size={15} />{error}</div>}

          <VoiceControls voice={voice} disabled={sending} />
          <form className="ai-composer" onSubmit={sendMessage}>
            <textarea
              ref={textareaRef}
              value={message}
              onChange={(event) => setMessage(event.target.value.slice(0, 4000))}
              onKeyDown={handleComposerKeyDown}
              placeholder={assistant.placeholder}
              rows={2}
              maxLength={4000}
              disabled={sending}
              aria-label="Escreva a sua mensagem"
            />
            <div className="ai-composer-footer">
              <span>Enter para enviar · Shift + Enter para nova linha · {message.length}/4000</span>
              <button type="submit" disabled={!message.trim() || sending} aria-label="Enviar mensagem">
                {sending ? <Activity size={17} className="ai-spin" /> : <Send size={17} />}
                Enviar
              </button>
            </div>
          </form>
          <div className="ai-disclaimer">A IA pode cometer erros. Confirme informações importantes antes de tomar decisões.</div>
        </section>
      </div>

      {activeAssistant === 'bi' && <InterventionPlansPanel />}
    </section>
  );
}

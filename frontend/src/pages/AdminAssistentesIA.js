import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, BarChart3, Bot, GraduationCap, MessageSquarePlus, Plus, Send,
  Sparkles, User, AlertCircle, Trash2,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import api from '../services/api';
import './AdminAssistentesIA.css';

const CHART_COLORS = ['#b96636', '#5275b4', '#3e8964', '#b56576', '#bc6c25', '#6a994e', '#77675c'];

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
                <Line type="monotone" dataKey={visuals.chart.dataKey || 'valor'} stroke="#3e8964" strokeWidth={2} />
              </LineChart>
            ) : (
              <BarChart data={visuals.chart.data}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey={visuals.chart.nameKey || 'etiqueta'} />
                <YAxis />
                <Tooltip />
                <Bar dataKey={visuals.chart.dataKey || 'valor'} fill="#b96636" />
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

export default function AdminAssistentesIA() {
  const [activeAssistant, setActiveAssistant] = useState('general');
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
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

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

  const sendMessage = async (event) => {
    event?.preventDefault();
    const cleanMessage = message.trim();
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
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          mode: data.mode || 'unknown',
          visuals: data.visuals || null,
        },
      ]);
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
    return null;
  };

  return (
    <section className="ai-page">
      <header className="ai-page-header">
        <div>
          <div className="ai-eyebrow"><Sparkles size={15} /> INTELIGÊNCIA ARTIFICIAL</div>
          <h1>Assistentes IA</h1>
          <p>Três assistentes com finalidades distintas: utilização do sistema, informação institucional e análise BI.</p>
        </div>
        <div className="ai-header-status">
          <div className="ai-status"><span /> Ambiente protegido</div>
          {budget && (
            <div className="ai-budget-status" title="Consumo registado no orçamento da IA">
              Orçamento: US$ {Number(budget.spentUsd || 0).toFixed(4)} / US$ {Number(budget.budgetUsd || 0).toFixed(2)}
            </div>
          )}
        </div>
      </header>

      <div className="ai-workspace">
        <aside className="ai-assistant-panel" aria-label="Seleccionar assistente">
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
                  <button type="button" onClick={() => loadConversation(item.id)} disabled={sending}>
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
            {conversation.map((item) => {
              const label = modeLabel(item.mode);
              return (
                <article className={`ai-message ${item.role}`} key={item.id}>
                  <div className="ai-message-avatar">
                    {item.role === 'user' ? <User size={16} /> : <Bot size={17} />}
                  </div>
                  <div className="ai-message-content">
                    <div className="ai-message-author">{item.role === 'user' ? 'Administrador' : assistant.title}</div>
                    <p>{item.content}</p>
                    <MessageVisuals visuals={item.visuals} />
                    {label && <span className={`ai-mode-label ${label.className}`}>{label.text}</span>}
                  </div>
                </article>
              );
            })}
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

          {conversation.length <= 1 && (
            <div className="ai-suggestions">
              <span>EXPERIMENTE PERGUNTAR</span>
              <div>
                {assistant.suggestions.map((suggestion) => (
                  <button type="button" key={suggestion} onClick={() => setMessage(suggestion)} disabled={sending}>
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && <div className="ai-error" role="alert"><AlertCircle size={15} />{error}</div>}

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
    </section>
  );
}

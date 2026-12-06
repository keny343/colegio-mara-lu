import React, { useEffect, useRef, useState } from 'react';
import { Activity, BarChart3, Bot, GraduationCap, Send, Sparkles, User, AlertCircle } from 'lucide-react';
import api from '../services/api';
import './AdminAssistentesIA.css';

const ASSISTANTS = [
  {
    id: 'general',
    label: 'Geral',
    title: 'Assistente geral',
    description: 'Ajuda com tecnologia, programação, escrita, organização e dúvidas do dia-a-dia.',
    icon: Sparkles,
    endpoint: '/assistants/general/messages',
    placeholder: 'Escreva a sua pergunta...',
    suggestions: ['Explica o que é uma API REST', 'Ajuda-me a estruturar um projecto', 'Revê este texto e melhora a clareza'],
  },
  {
    id: 'institutional',
    label: 'Institucional',
    title: 'Assistente institucional',
    description: 'Apoio sobre informação académica e procedimentos do Colégio Mara e Lu.',
    icon: GraduationCap,
    endpoint: '/assistants/institutional/messages',
    placeholder: 'Pergunte sobre o funcionamento da instituição...',
    suggestions: ['Quais são os períodos académicos?', 'Como funciona a avaliação?', 'Que informação institucional está disponível?'],
  },
  {
    id: 'bi',
    label: 'BI',
    title: 'Assistente de BI',
    description: 'Apoio à análise e interpretação de indicadores de gestão escolar.',
    icon: BarChart3,
    endpoint: '/assistants/bi/messages',
    placeholder: 'Pergunte sobre indicadores e análise de dados...',
    suggestions: ['Que indicadores são úteis para a gestão escolar?', 'Como calcular a taxa de aprovação?', 'Como analisar a evolução das matrículas?'],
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

export default function AdminAssistentesIA() {
  const [activeAssistant, setActiveAssistant] = useState('general');
  const [conversations, setConversations] = useState(() =>
    Object.fromEntries(ASSISTANTS.map((assistant) => [assistant.id, [makeWelcome(assistant)]]))
  );
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [budget, setBudget] = useState(null);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  const assistant = ASSISTANTS.find((item) => item.id === activeAssistant) || ASSISTANTS[0];
  const conversation = conversations[activeAssistant] || [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [conversation, sending]);

  useEffect(() => {
    let active = true;
    api.get('/assistants/usage')
      .then((response) => {
        if (active) setBudget(response.data?.data || null);
      })
      .catch(() => {
        if (active) setBudget(null);
      });
    return () => { active = false; };
  }, []);

  const updateConversation = (assistantId, updater) => {
    setConversations((current) => ({
      ...current,
      [assistantId]: updater(current[assistantId] || []),
    }));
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
      });
      const data = response.data?.data;
      if (!data || typeof data.reply !== 'string') {
        throw new Error('O servidor devolveu uma resposta inválida.');
      }

      updateConversation(activeAssistant, (items) => [
        ...items,
        {
          id: `assistant-1796565463241`,
          role: 'assistant',
          content: data.reply,
          mode: data.mode || 'unknown',
        },
      ]);
      const usageResponse = await api.get('/assistants/usage');
      setBudget(usageResponse.data?.data || null);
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

  const clearConversation = () => {
    setConversations((current) => ({
      ...current,
      [activeAssistant]: [makeWelcome(assistant)],
    }));
    setError('');
  };

  const chooseAssistant = (id) => {
    if (sending) return;
    setActiveAssistant(id);
    setError('');
  };

  return (
    <section className="ai-page">
      <header className="ai-page-header">
        <div>
          <div className="ai-eyebrow"><Sparkles size={15} /> INTELIGÊNCIA ARTIFICIAL</div>
          <h1>Assistentes IA</h1>
          <p>Um único espaço para conversar com os assistentes do Colégio Mara e Lu.</p>
        </div>
        <div className="ai-header-status">
          <div className="ai-status"><span /> Ambiente protegido</div>
          {budget && (
            <div className="ai-budget-status" title="Consumo registado no orçamento da IA">
              Orçamento: US$ {budget.spentUsd.toFixed(4)} / US$ {budget.budgetUsd.toFixed(2)}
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
          <div className="ai-panel-note">
            <AlertCircle size={16} />
            <p>As respostas dependem das informações e dos serviços actualmente ligados a cada assistente.</p>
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
            <button type="button" className="ai-clear-button" onClick={clearConversation} disabled={sending}>
              Limpar conversa
            </button>
          </div>

          <div className="ai-messages" aria-live="polite">
            {conversation.map((item) => (
              <article className={`ai-message ${item.role}`} key={item.id}>
                <div className="ai-message-avatar">
                  {item.role === 'user' ? <User size={16} /> : <Bot size={17} />}
                </div>
                <div className="ai-message-content">
                  <div className="ai-message-author">{item.role === 'user' ? 'Administrador' : assistant.title}</div>
                  <p>{item.content}</p>
                  {item.mode === 'mock' && <span className="ai-mode-label">Modo de demonstração</span>}
                  {item.mode === 'openai' && <span className="ai-mode-label live">Resposta IA</span>}
                </div>
              </article>
            ))}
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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Plus, Send, Trash2, MessageSquare, AlertCircle, Loader2 } from 'lucide-react';
import api from '../services/api';
import useVoiceChat from '../hooks/useVoiceChat';
import VoiceControls from '../components/VoiceControls';
import MarkdownText from '../components/MarkdownText';
import AssistantMemoryPanel from '../components/AssistantMemoryPanel';
import './AssistenteGeral.css';

export default function AssistenteGeral() {
  const [messages, setMessages] = useState([{
    id: 'welcome',
    role: 'assistant',
    content: 'Olá! Sou o Assistente Geral do Colégio Mara e Lu. Posso ajudar a compreender e utilizar as funcionalidades disponíveis no seu perfil.',
    mode: 'local',
  }]);
  const [history, setHistory] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [memoryVersion, setMemoryVersion] = useState(0);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const sendMessageRef = useRef(() => {});

  const refreshHistory = useCallback(async () => {
    try {
      const response = await api.get('/assistants/general/conversations');
      setHistory(response.data?.data || []);
    } catch (_) {
      setHistory([]);
    }
  }, []);

  useEffect(() => {
    refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  const newConversation = () => {
    if (loading) return;
    setConversationId(null);
    setMessages([{
      id: 'welcome-' + Date.now(),
      role: 'assistant',
      content: 'Nova conversa iniciada. Como posso ajudar?',
      mode: 'local',
    }]);
    setError('');
  };

  const openConversation = async (id) => {
    if (loading) return;
    try {
      const response = await api.get('/assistants/conversations/' + encodeURIComponent(id));
      const data = response.data?.data;
      if (!data || data.assistant !== 'general') throw new Error('Conversa inválida.');
      setConversationId(data.id);
      setMessages((data.messages || []).map((item) => ({
        id: item.id,
        role: item.role,
        content: item.content,
        mode: item.mode || null,
      })));
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Não foi possível abrir a conversa.');
    }
  };

  const deleteConversation = async (id) => {
    try {
      await api.delete('/assistants/conversations/' + encodeURIComponent(id));
      if (conversationId === id) newConversation();
      await refreshHistory();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível eliminar a conversa.');
    }
  };

  const voice = useVoiceChat({
    disabled: loading,
    onInterim: (text) => setMessage(text.slice(0, 4000)),
    onFinal: (text) => sendMessageRef.current(null, text),
  });

  const sendMessage = async (event, spoken) => {
    if (event && event.preventDefault) event.preventDefault();
    const clean = (typeof spoken === 'string' ? spoken : message).trim();
    if (!clean || loading) return;

    setMessage('');
    setError('');
    setMessages((current) => current.concat({
      id: 'user-' + Date.now(),
      role: 'user',
      content: clean,
    }));
    setLoading(true);

    try {
      const response = await api.post('/assistants/general/messages', {
        message: clean,
        conversationId: conversationId || undefined,
      });
      const data = response.data?.data;
      if (!data || typeof data.reply !== 'string') {
        throw new Error('O servidor devolveu uma resposta inválida.');
      }
      if (data.conversationId) setConversationId(data.conversationId);
      setMessages((current) => current.concat({
        id: 'assistant-' + Date.now(),
        role: 'assistant',
        content: data.reply,
        mode: data.mode || null,
      }));
      voice.onAssistantReply(data.speech || data.reply);
      if (data.mode === 'memory') setMemoryVersion((value) => value + 1);
      await refreshHistory();
    } catch (requestError) {
      const readable = requestError.response?.data?.message || requestError.message || 'Não foi possível contactar o assistente.';
      setError(readable);
      const recoveredId = requestError.response?.data?.conversationId;
      if (recoveredId) setConversationId(recoveredId);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  sendMessageRef.current = sendMessage;

  return (
    <main className="general-ai-page">
      <section className="general-ai-shell">
        <header className="general-ai-header">
          <div className="general-ai-brand">
            <span className="general-ai-icon"><Bot size={24} /></span>
            <div>
              <h1>Assistente Geral</h1>
              <p>Ajuda para utilizar o sistema escolar, de acordo com o seu perfil</p>
            </div>
          </div>
          <button type="button" className="general-ai-new" onClick={newConversation} disabled={loading}>
            <Plus size={16} /> Nova conversa
          </button>
        </header>

        <div className="general-ai-content">
          <aside className="general-ai-history">
            <h2>Conversas anteriores</h2>
            {history.length === 0 && <p className="general-ai-muted">Ainda não existem conversas guardadas.</p>}
            {history.map((item) => (
              <div className={'general-ai-history-item' + (conversationId === item.id ? ' active' : '')} key={item.id}>
                <button type="button" onClick={() => openConversation(item.id)} disabled={loading}>
                  <MessageSquare size={15} />
                  <span>{item.title}</span>
                </button>
                <button type="button" className="general-ai-delete" onClick={() => deleteConversation(item.id)} aria-label="Eliminar conversa" disabled={loading}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <AssistantMemoryPanel assistant="general" refreshKey={memoryVersion} disabled={loading} />
          </aside>

          <section className="general-ai-chat">
            <div className="general-ai-messages" aria-live="polite">
              {messages.map((item) => (
                <article className={'general-ai-message ' + item.role} key={item.id}>
                  <span className="general-ai-message-icon">{item.role === 'assistant' ? <Bot size={17} /> : 'U'}</span>
                  <div>
                    <strong>{item.role === 'assistant' ? 'Assistente Geral' : 'Você'}</strong>
                    {item.role === 'assistant' ? <MarkdownText text={item.content} /> : <p>{item.content}</p>}
                    {item.mode === 'mock' && <small>Modo de demonstração</small>}
                    {item.mode === 'openai' && <small>Resposta IA</small>}
                    {item.mode === 'memory' && <small>Memória</small>}
                    {item.mode === 'data' && <small>Dados do sistema</small>}
                  </div>
                </article>
              ))}
              {loading && (
                <div className="general-ai-loading"><Loader2 size={17} className="general-ai-spin" /> A preparar resposta...</div>
              )}
              <div ref={endRef} />
            </div>

            {error && <div className="general-ai-error" role="alert"><AlertCircle size={16} /> {error}</div>}

            <VoiceControls voice={voice} disabled={loading} />
            <form className="general-ai-composer" onSubmit={sendMessage}>
              <textarea
                ref={inputRef}
                value={message}
                onChange={(event) => setMessage(event.target.value.slice(0, 4000))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder="Escreva a sua pergunta..."
                rows={2}
                maxLength={4000}
                disabled={loading}
                aria-label="Escreva a sua pergunta"
              />
              <div>
                <small>Enter para enviar · Shift + Enter para nova linha · {message.length}/4000</small>
                <button type="submit" disabled={!message.trim() || loading}>
                  <Send size={16} /> Enviar
                </button>
              </div>
            </form>
            <p className="general-ai-disclaimer">Não partilhe palavras-passe, códigos de acesso ou dados pessoais de terceiros. Confirme informações importantes junto da administração.</p>
          </section>
        </div>
      </section>
    </main>
  );
}

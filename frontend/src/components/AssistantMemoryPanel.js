import React, { useCallback, useEffect, useState } from 'react';
import { Brain, Trash2 } from 'lucide-react';
import api from '../services/api';
import './AssistantMemoryPanel.css';

/**
 * Notas que o utilizador pediu ao assistente para lembrar ("Lembra-te que…").
 * Mostra apenas as do próprio utilizador e deste assistente; permite apagar.
 * `refreshKey` muda quando uma resposta do assistente altera a memória.
 */
export default function AssistantMemoryPanel({ assistant, refreshKey = 0, disabled = false }) {
  const [memories, setMemories] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await api.get(`/assistants/${assistant}/memories`);
      setMemories(response.data?.data || []);
      setError('');
    } catch (_) {
      setMemories([]);
    }
  }, [assistant]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const remove = async (id) => {
    try {
      await api.delete(`/assistants/${assistant}/memories/${encodeURIComponent(id)}`);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível apagar a nota.');
    }
  };

  const clearAll = async () => {
    if (!window.confirm('Apagar todas as notas que este assistente guardou sobre ti?')) return;
    try {
      await api.delete(`/assistants/${assistant}/memories`);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível apagar a memória.');
    }
  };

  return (
    <section className="ai-memory-panel" aria-labelledby={`ai-memory-${assistant}`}>
      <div className="ai-memory-heading">
        <span id={`ai-memory-${assistant}`}><Brain size={13} /> MEMÓRIA</span>
        {memories.length > 0 && (
          <button type="button" onClick={clearAll} disabled={disabled}>Apagar tudo</button>
        )}
      </div>
      {memories.length === 0 ? (
        <p className="ai-memory-empty">
          Escreve “Lembra-te que …” para eu guardar algo para as próximas conversas.
        </p>
      ) : (
        <ul>
          {memories.map((item) => (
            <li key={item.id}>
              <span>{item.content}</span>
              <button
                type="button"
                aria-label={`Apagar a nota: ${item.content}`}
                onClick={() => remove(item.id)}
                disabled={disabled}
              >
                <Trash2 size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="ai-memory-error" role="alert">{error}</p>}
    </section>
  );
}

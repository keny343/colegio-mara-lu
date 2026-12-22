import React, { useState } from 'react';
import { BellRing, Send, X } from 'lucide-react';
import api from '../services/api';

/**
 * Alertas aos professores e coordenadores, sempre com confirmação:
 * 1) «Preparar alertas» mostra quem recebe o quê; 2) «Enviar» grava as
 * notificações. Avisos iguais dos últimos 7 dias não se repetem.
 */
export default function AlertasDecisao() {
  const [plano, setPlano] = useState(null);
  const [estado, setEstado] = useState('');
  const [aviso, setAviso] = useState('');

  const preparar = async () => {
    setEstado('a-preparar');
    setAviso('');
    try {
      const response = await api.post('/assistants/bi/alerts/preview');
      setPlano(response.data?.data || null);
    } catch (_) {
      setAviso('Não foi possível preparar os alertas.');
    } finally {
      setEstado('');
    }
  };

  const enviar = async () => {
    setEstado('a-enviar');
    try {
      const response = await api.post('/assistants/bi/alerts/send', { confirmar: true });
      const r = response.data?.data || {};
      setAviso(`${r.enviados || 0} alerta(s) enviados${r.ignorados ? `; ${r.ignorados} já tinham sido enviados nos últimos 7 dias` : ''}.`);
      setPlano(null);
    } catch (_) {
      setAviso('Não foi possível enviar os alertas.');
    } finally {
      setEstado('');
    }
  };

  const novos = plano ? plano.alertas.filter((a) => !a.repetido) : [];

  return (
    <div className="painel-alertas">
      {!plano && (
        <button type="button" onClick={preparar} disabled={estado === 'a-preparar'}>
          <BellRing size={14} /> {estado === 'a-preparar' ? 'A preparar…' : 'Preparar alertas para professores e coordenadores'}
        </button>
      )}
      {aviso && <p className="painel-alertas-aviso" role="status">{aviso}</p>}
      {plano && (
        <div className="painel-alertas-lista">
          <p>
            <b>{novos.length}</b> alerta(s) novo(s) para enviar
            {plano.total > novos.length ? ` (${plano.total - novos.length} já enviados nos últimos 7 dias)` : ''}.
            Cada pessoa só recebe dados das suas turmas.
          </p>
          <ul>
            {plano.alertas.map((a) => (
              <li key={`${a.usuario_id}-${a.tipo}`} className={a.repetido ? 'repetido' : ''}>
                <b>{a.destinatario}</b> ({a.perfil}) — {a.titulo}
                {a.repetido && <em> · já enviado</em>}
                <small>{a.mensagem}</small>
              </li>
            ))}
          </ul>
          <div className="painel-alertas-acoes">
            <button type="button" className="primario" onClick={enviar} disabled={!novos.length || estado === 'a-enviar'}>
              <Send size={14} /> {estado === 'a-enviar' ? 'A enviar…' : `Enviar ${novos.length} alerta(s)`}
            </button>
            <button type="button" onClick={() => setPlano(null)} disabled={estado === 'a-enviar'}>
              <X size={14} /> Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

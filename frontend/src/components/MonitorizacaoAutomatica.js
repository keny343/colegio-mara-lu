import React, { useState } from 'react';
import api from '../services/api';
import { useFetch } from '../hooks/useFetch';

const data = (iso) => (iso ? new Date(iso).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/**
 * Monitorização automática: o servidor verifica o painel periodicamente e avisa
 * a direcção no sino quando há indicadores a vermelho. Aqui vê-se o estado e
 * pode-se pedir uma verificação imediata.
 */
export default function MonitorizacaoAutomatica() {
  const [versao, setVersao] = useState(0);
  const [aviso, setAviso] = useState('');
  const [aVerificar, setAVerificar] = useState(false);
  const { data: resp, error } = useFetch((signal) => api.get('/assistants/bi/monitorizacao', { signal }), [versao]);
  const info = resp?.data;
  if (error || !info) return null;

  const verificarAgora = async () => {
    setAVerificar(true);
    setAviso('');
    try {
      const r = (await api.post('/assistants/bi/monitorizacao/verificar', {})).data?.data || {};
      setAviso(r.notificados
        ? `Verificação feita: ${r.vermelhos.length} indicador(es) a vermelho. A direcção foi avisada no sino.`
        : 'Verificação feita: nada a assinalar.');
      setVersao((v) => v + 1);
    } catch (e) {
      setAviso(e.response?.data?.message || 'Não foi possível fazer a verificação agora.');
    } finally {
      setAVerificar(false);
    }
  };

  return (
    <div className="painel-alertas painel-monitorizacao">
      <p>
        <strong>Monitorização automática:</strong>{' '}
        {info.activo
          ? `de ${info.intervaloDias} em ${info.intervaloDias} dia(s) · última verificação ${data(info.ultimaVerificacao)} · próxima ${data(info.proximaVerificacao)}`
          : 'desligada'}
      </p>
      <button type="button" onClick={verificarAgora} disabled={aVerificar}>
        {aVerificar ? 'A verificar…' : 'Verificar agora'}
      </button>
      {aviso && <p className="painel-alertas-aviso" role="status">{aviso}</p>}
    </div>
  );
}

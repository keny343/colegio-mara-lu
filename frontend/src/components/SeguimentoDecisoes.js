import React from 'react';
import api from '../services/api';
import { useFetch } from '../hooks/useFetch';

const ESTADOS = {
  resolvido: 'Resolvido',
  'a melhorar': 'A melhorar',
  'sem alteração': 'Sem alteração',
  piorou: 'Piorou',
  'sem dados': 'Sem dados',
};

/**
 * Seguimento das decisões: para cada alerta enviado (últimos 60 dias), o valor
 * de partida e o valor de hoje (alunos com negativas ou notas em falta).
 */
export default function SeguimentoDecisoes() {
  const { data, loading, error } = useFetch((signal) => api.get('/assistants/bi/seguimento', { signal }), []);
  const info = data?.data;
  if (loading && !info) return null;
  if (error) return <p className="painel-estado">Não foi possível medir o seguimento das decisões.</p>;
  if (!info || !info.decisoes?.length) return null;
  const r = info.resumo;
  return (
    <details className="painel-seguimento">
      <summary>
        Seguimento dos alertas enviados: {r.resolvidos} resolvido(s) · {r.a_melhorar} a melhorar · {r.sem_alteracao} sem alteração · {r.piorou} piorou
      </summary>
      <table>
        <thead>
          <tr><th>Enviado</th><th>Destinatário</th><th>Alerta</th><th>Antes</th><th>Hoje</th><th>Resultado</th></tr>
        </thead>
        <tbody>
          {info.decisoes.map((d) => (
            <tr key={d.id}>
              <td>{new Date(d.enviado_em).toLocaleDateString('pt-PT')}</td>
              <td>{d.destinatario}</td>
              <td>{d.tipo === 'notas' ? 'Notas por lançar' : 'Alunos com negativas'}</td>
              <td>{d.valor_inicial}</td>
              <td>{d.valor_actual ?? '—'}</td>
              <td><span className={`seguimento-estado seguimento-estado--${d.estado.replace(/\s/g, '-')}`}>{ESTADOS[d.estado] || d.estado}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

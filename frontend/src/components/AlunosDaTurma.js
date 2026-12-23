import React from 'react';
import { X } from 'lucide-react';
import api from '../services/api';
import { useFetch } from '../hooks/useFetch';

const fmt = (v) => (typeof v === 'number' ? v.toLocaleString('pt-PT', { maximumFractionDigits: 1 }) : '—');

/** Detalhe de uma turma do painel: alunos ordenados pelo índice de risco. */
export default function AlunosDaTurma({ turma, onClose }) {
  const { data, loading, error } = useFetch(
    (signal) => api.get(`/assistants/bi/turmas/${turma.id}/alunos`, { signal }),
    [turma.id]
  );
  const alunos = data?.data?.alunos || [];
  return (
    <div className="painel-turma" role="region" aria-label={`Alunos da turma ${turma.nome}`}>
      <div className="painel-turma-head">
        <h4>{turma.nome} — alunos por índice de risco</h4>
        <button type="button" onClick={onClose} aria-label="Fechar o detalhe da turma"><X size={14} /></button>
      </div>
      {loading && !alunos.length && <p className="painel-estado">A carregar…</p>}
      {error && <p className="painel-estado painel-erro">Não foi possível obter os alunos desta turma.</p>}
      {alunos.length > 0 && (
        <table>
          <thead>
            <tr><th>Aluno</th><th>Média</th><th>Negativas</th><th>Índice</th><th>Nível</th><th>Motivos</th></tr>
          </thead>
          <tbody>
            {alunos.map((a) => (
              <tr key={a.matricula_id}>
                <td>{a.aluno}</td>
                <td>{`${fmt(a.media_geral)}${a.escala_maxima ? ` / ${a.escala_maxima}` : ''}`}</td>
                <td>{a.negativas}</td>
                <td>{a.indice}</td>
                <td><span className={`risco risco--${a.nivel === 'médio' ? 'medio' : a.nivel}`}>{a.nivel}</span></td>
                <td className="motivos">{a.motivos}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

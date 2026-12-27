import React, { useState } from 'react';
import { History } from 'lucide-react';
import api from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { Button, Badge, LoadingState, ErrorState, EmptyState } from './ui';

const PROVAS = {
  '1PP': '1.ª parcial', '1PT': '1.ª trimestral', '2PP': '2.ª parcial', '2PT': '2.ª trimestral',
  '3PP': '3.ª parcial', '3PT': '3.ª trimestral', REC: 'Recurso', EXN: 'Exame Nacional', DEF: 'Defesa Final', CH2: '2.ª chamada',
};
const fmtNota = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-PT', { maximumFractionDigits: 2 }));
const fmtDataHora = (v) => (v ? new Date(v).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/** Histórico de lançamentos e alterações das notas de uma disciplina numa turma. */
export default function HistoricoNotas({ baseNotas, turmaId, disciplinaId, versao }) {
  const [aberto, setAberto] = useState(false);
  const [soAlteracoes, setSoAlteracoes] = useState(true);
  const { data, loading, error, refetch } = useFetch(
    (signal) => api.get(`${baseNotas}/turmas/${turmaId}/notas/${disciplinaId}/historico`, { signal }),
    [baseNotas, turmaId, disciplinaId, versao]
  );
  const registos = data?.registos || [];
  const lista = soAlteracoes ? registos.filter((r) => r.accao === 'alteracao') : registos;
  const n = data?.alteracoes ?? 0;

  return (
    <div className="card historico-notas-card">
      <div className="historico-notas-topo">
        <h3 className="nota-section-title"><History size={17} aria-hidden="true" /> Histórico de alterações</h3>
        <Button variant="outline" size="sm" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
          {aberto ? 'Esconder' : `Ver histórico (${n} alteraç${n === 1 ? 'ão' : 'ões'})`}
        </Button>
      </div>
      {aberto && (
        loading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={refetch} /> : (
          <>
            <label className="historico-notas-filtro">
              <input type="checkbox" checked={soAlteracoes} onChange={(e) => setSoAlteracoes(e.target.checked)} />
              {' '}Mostrar só alterações (esconder primeiros lançamentos)
            </label>
            {lista.length === 0 ? (
              <EmptyState title={soAlteracoes ? 'Nenhuma nota foi alterada' : 'Sem registos'} message="Os registos começam a partir desta versão do sistema." />
            ) : (
              <div className="table-wrap">
                <table className="table historico-notas-tabela">
                  <thead>
                    <tr><th>Data</th><th>Aluno</th><th>Prova</th><th className="th-center">Nota</th><th>Motivo</th><th>Por</th></tr>
                  </thead>
                  <tbody>
                    {lista.map((r) => (
                      <tr key={r.id}>
                        <td data-label="Data" className="historico-nowrap">{fmtDataHora(r.em)}</td>
                        <td data-label="Aluno">{r.aluno}</td>
                        <td data-label="Prova">{PROVAS[r.periodo] || r.periodo}</td>
                        <td data-label="Nota" className="td-center historico-nowrap">
                          {r.accao === 'alteracao'
                            ? <>{fmtNota(r.anterior)} → <strong>{fmtNota(r.nova)}</strong></>
                            : <><strong>{fmtNota(r.nova)}</strong> <Badge tone="neutral">lançada</Badge></>}
                        </td>
                        <td data-label="Motivo">{r.motivo || '—'}</td>
                        <td data-label="Por">{r.por || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}

import React from 'react';
import { Link } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Brain, RefreshCw } from 'lucide-react';
import api from '../services/api';
import { useFetch } from '../hooks/useFetch';
import AlertasDecisao from './AlertasDecisao';
import './PainelDireccao.css';

const formatNumber = (value) => (typeof value === 'number'
  ? value.toLocaleString('pt-PT', { maximumFractionDigits: 1 })
  : value ?? '—');

/**
 * Painel da direcção: os principais indicadores académicos e institucionais,
 * calculados no servidor (sem IA). Para aprofundar, abre o Assistente BI.
 */
export default function PainelDireccao() {
  const { data, loading, error, refetch } = useFetch(
    (signal) => api.get('/assistants/bi/painel', { signal }),
    []
  );
  const painel = data?.data;

  return (
    <section className="painel-direccao" aria-labelledby="painel-direccao-titulo">
      <div className="painel-head">
        <div>
          <h3 id="painel-direccao-titulo">Painel da direcção</h3>
          <p>
            Desempenho académico e institucional neste momento
            {painel?.generatedAt ? ` · actualizado ${new Date(painel.generatedAt).toLocaleString('pt-PT')}` : ''}
          </p>
        </div>
        <div className="painel-acoes">
          <button type="button" onClick={refetch} disabled={loading} aria-label="Actualizar o painel">
            <RefreshCw size={14} /> Actualizar
          </button>
          <Link to="/admin/assistentes-ia" className="painel-link">
            <Brain size={14} /> Analisar no Assistente BI
          </Link>
        </div>
      </div>

      {loading && !painel && <p className="painel-estado">A calcular os indicadores…</p>}
      {error && !painel && (
        <p className="painel-estado painel-erro">Não foi possível calcular o painel neste momento.</p>
      )}

      {painel && painel.insufficientData && (
        <p className="painel-estado">Ainda não há dados suficientes para o painel.</p>
      )}

      {painel && !painel.insufficientData && (
        <>
          <div className="painel-cards">
            {(painel.cards || []).map((card) => (
              <div className="painel-card" key={card.label}>
                <strong>{formatNumber(card.value)}</strong>
                <span>{card.label}</span>
              </div>
            ))}
          </div>

          {(painel.insights || []).length > 0 && (
            <ul className="painel-leituras">
              {painel.insights.map((i) => (
                <li key={i.title} className={`painel-leitura painel-leitura--${i.type}`}>
                  <b>{i.title}:</b> {i.detail}
                </li>
              ))}
            </ul>
          )}

          <AlertasDecisao />

          <div className="painel-corpo">
            {painel.chart?.data?.length > 0 && (
              <div className="painel-grafico">
                <h4>{painel.chart.title}</h4>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={painel.chart.data}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="etiqueta" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v) => `${formatNumber(v)} %`} />
                    <Bar dataKey="valor" fill="#b96636" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            {painel.table?.rows?.length > 0 && (
              <div className="painel-tabela">
                <table>
                  <thead>
                    <tr>{painel.table.columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {painel.table.rows.map((row) => (
                      <tr key={row.turma}>
                        {painel.table.columns.map((c) => <td key={c.key}>{formatNumber(row[c.key])}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

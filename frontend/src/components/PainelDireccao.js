import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { Brain, RefreshCw, Target, ArrowDown, ArrowUp } from 'lucide-react';
import api from '../services/api';
import { CHART_PRIMARY, CHART_POSITIVE } from '../theme/chartColors';
import { useFetch } from '../hooks/useFetch';
import AlertasDecisao from './AlertasDecisao';
import MetasDireccao from './MetasDireccao';
import SeguimentoDecisoes from './SeguimentoDecisoes';
import MonitorizacaoAutomatica from './MonitorizacaoAutomatica';
import AlunosDaTurma from './AlunosDaTurma';
import './PainelDireccao.css';

const formatNumber = (value) => (typeof value === 'number'
  ? value.toLocaleString('pt-PT', { maximumFractionDigits: 1 })
  : value ?? '—');

const ESTADO_TEXTO = { verde: 'Dentro da meta', amarelo: 'Perto da meta', vermelho: 'Fora da meta' };

function Variacao({ card }) {
  if (card.variacao === undefined || card.variacao === null) return null;
  const bom = card.melhorSeDescer ? card.variacao <= 0 : card.variacao >= 0;
  const Icone = card.variacao > 0 ? ArrowUp : ArrowDown;
  return (
    <em className={`painel-variacao ${bom ? 'bom' : 'mau'}`} title={card.variacaoTexto}>
      <Icone size={12} aria-hidden="true" /> {card.variacaoTexto}
    </em>
  );
}

/**
 * Painel da direcção: indicadores académicos e institucionais calculados no
 * servidor (sem IA), com filtros, metas (semáforos), evolução por trimestre,
 * prioridade de apoio, detalhe por turma e seguimento das decisões.
 */
export default function PainelDireccao() {
  const [filtros, setFiltros] = useState({ trimestre: '', classe: '', curso_id: '' });
  const [verMetas, setVerMetas] = useState(false);
  const [turmaAberta, setTurmaAberta] = useState(null);

  const params = Object.fromEntries(Object.entries(filtros).filter(([, v]) => v !== ''));
  const chave = JSON.stringify(params);
  const { data, loading, error, refetch } = useFetch(
    (signal) => api.get('/assistants/bi/painel', Object.keys(params).length ? { signal, params } : { signal }),
    [chave]
  );
  const painel = data?.data;
  const opcoes = painel?.filtros?.opcoes || { classes: [], cursos: [] };
  const mudarFiltro = (campo) => (e) => { setTurmaAberta(null); setFiltros((f) => ({ ...f, [campo]: e.target.value })); };
  const evolucao = (painel?.evolucao || []).filter((t) => t.alunos > 0);

  return (
    <section className="painel-direccao" aria-labelledby="painel-direccao-titulo">
      <div className="painel-head">
        <div>
          <h3 id="painel-direccao-titulo">Painel da direcção</h3>
          <p>
            {painel?.filtros?.descricao ? `${painel.filtros.descricao} · ` : ''}
            Desempenho académico e institucional neste momento
            {painel?.generatedAt ? ` · actualizado ${new Date(painel.generatedAt).toLocaleString('pt-PT')}` : ''}
          </p>
        </div>
        <div className="painel-acoes">
          <button type="button" onClick={() => setVerMetas(true)}>
            <Target size={14} /> Metas
          </button>
          <button type="button" onClick={refetch} disabled={loading} aria-label="Actualizar o painel">
            <RefreshCw size={14} /> Actualizar
          </button>
          <Link to="/admin/assistentes-ia" className="painel-link">
            <Brain size={14} /> Analisar no Assistente BI
          </Link>
        </div>
      </div>

      <div className="painel-filtros" role="group" aria-label="Filtros do painel">
        <label>
          Trimestre
          <select value={filtros.trimestre} onChange={mudarFiltro('trimestre')}>
            <option value="">Ano até agora</option>
            <option value="1">1.º trimestre</option>
            <option value="2">2.º trimestre</option>
            <option value="3">3.º trimestre</option>
          </select>
        </label>
        <label>
          Classe
          <select value={filtros.classe} onChange={mudarFiltro('classe')}>
            <option value="">Todas</option>
            {opcoes.classes.map((c) => <option key={c} value={c}>{c}.ª classe</option>)}
          </select>
        </label>
        <label>
          Curso
          <select value={filtros.curso_id} onChange={mudarFiltro('curso_id')}>
            <option value="">Todos</option>
            {opcoes.cursos.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </label>
      </div>

      {loading && !painel && <p className="painel-estado">A calcular os indicadores…</p>}
      {error && !painel && (
        <p className="painel-estado painel-erro">Não foi possível calcular o painel neste momento.</p>
      )}

      {painel && painel.insufficientData && (
        <p className="painel-estado">Ainda não há dados suficientes para o painel com estes filtros.</p>
      )}

      {painel && !painel.insufficientData && (
        <>
          <div className="painel-cards">
            {(painel.cards || []).map((card) => (
              <div className={`painel-card${card.estado ? ` painel-card--${card.estado}` : ''}`} key={card.label}>
                <strong>{formatNumber(card.value)}</strong>
                <span>{card.label}</span>
                {card.estado && (
                  <small className="painel-meta">
                    <i className={`painel-semaforo painel-semaforo--${card.estado}`} aria-hidden="true" />
                    {ESTADO_TEXTO[card.estado]} · {card.meta}
                  </small>
                )}
                <Variacao card={card} />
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

          {(painel.riscoAlto || []).length > 0 && (
            <div className="painel-prioridade">
              <h4>Prioridade de apoio (índice de risco alto)</h4>
              <ol>
                {painel.riscoAlto.map((r) => (
                  <li key={r.matricula_id}>
                    <b>{r.aluno}</b> — {r.turma} · índice {r.indice}
                    <small>{r.motivos}</small>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <MonitorizacaoAutomatica />
          <AlertasDecisao />
          <SeguimentoDecisoes />

          <div className="painel-corpo">
            {painel.chart?.data?.length > 0 && (
              <div className="painel-grafico">
                <h4>{painel.chart.title}</h4>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={painel.chart.data}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="etiqueta" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(v) => `${formatNumber(v)} %`} />
                    <Bar dataKey="valor" fill={CHART_PRIMARY} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            {evolucao.length > 1 && !filtros.trimestre && (
              <div className="painel-grafico">
                <h4>Alunos com negativas por trimestre (%)</h4>
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={evolucao.map((t) => ({ etiqueta: `${t.trimestre}.º trim.`, valor: t.com_negativas_pct }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="etiqueta" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(v) => `${formatNumber(v)} %`} />
                    <Line type="monotone" dataKey="valor" stroke={CHART_POSITIVE} strokeWidth={2} dot />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {painel.table?.rows?.length > 0 && (
            <div className="painel-tabela">
              <p className="painel-dica">Clique numa turma para ver os alunos e o índice de risco.</p>
              <table>
                <thead>
                  <tr>{painel.table.columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr>
                </thead>
                <tbody>
                  {painel.table.rows.map((row) => (
                    <tr
                      key={row.turma}
                      className={turmaAberta?.id === row.turma_id ? 'aberta' : ''}
                      tabIndex={0}
                      aria-expanded={turmaAberta?.id === row.turma_id}
                      onClick={() => setTurmaAberta(turmaAberta?.id === row.turma_id ? null : { id: row.turma_id, nome: row.turma })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setTurmaAberta(turmaAberta?.id === row.turma_id ? null : { id: row.turma_id, nome: row.turma });
                        }
                      }}
                    >
                      {painel.table.columns.map((c) => <td key={c.key}>{formatNumber(row[c.key])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {turmaAberta && (
            <AlunosDaTurma turma={turmaAberta} onClose={() => setTurmaAberta(null)} />
          )}
        </>
      )}

      {verMetas && <MetasDireccao onClose={() => setVerMetas(false)} onSaved={refetch} />}
    </section>
  );
}

import React, { useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ScatterChart, Scatter, ZAxis, Cell, ReferenceLine,
} from 'recharts';
import { BarChart3, Search, FlaskConical, TrendingUp, Brain, Database, AlertTriangle } from 'lucide-react';
import api from '../services/api';
import { useFetch } from '../hooks/useFetch';
import {
  PageHeader, Tabs, Card, StatCard, DataTable, Badge, Button, Select, Input, FormField, LoadingState, ErrorState, EmptyState,
} from '../components/ui';
import { CHART_COLORS, CHART_PRIMARY, CHART_GRID } from '../theme/chartColors';
import './AdminAnaliseDados.css';

const fmt = (v, sufixo = '') => (v === null || v === undefined || v === '' ? '—' : `${Number(v).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}${sufixo}`);
const fmtR = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct3 = (v) => (v === null || v === undefined ? '—' : `${(Number(v) * 100).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%`);

const SECCOES = [
  { value: 'estatistica', label: 'Estatística', icon: <BarChart3 size={15} /> },
  { value: 'diagnostico', label: 'Diagnóstico', icon: <Search size={15} /> },
  { value: 'cenarios', label: 'Cenários', icon: <FlaskConical size={15} /> },
  { value: 'impacto', label: 'Impacto das decisões', icon: <TrendingUp size={15} /> },
  { value: 'previsao', label: 'Previsão', icon: <Brain size={15} /> },
  { value: 'modelo', label: 'Modelo de dados', icon: <Database size={15} /> },
];

function useAnalise(tipo, classe) {
  const params = classe !== '' ? { classe } : undefined;
  return useFetch((signal) => api.get(`/assistants/bi/analise/${tipo}`, params ? { signal, params } : { signal }), [tipo, classe]);
}

function Estado({ loading, error, refetch, vazio, children }) {
  if (loading) return <LoadingState label="A calcular…" />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (vazio) return <EmptyState title="Sem dados suficientes" message={vazio} />;
  return children;
}

function Cartoes({ cards = [] }) {
  return (
    <div className="stats-grid ad-cards">
      {cards.map((c) => <StatCard key={c.label} value={typeof c.value === 'number' ? (/\(r\)/.test(c.label) ? fmtR(c.value) : fmt(c.value)) : c.value} label={c.label} tone="castanho" variant="quiet" />)}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Estatistica({ classe }) {
  const { data, loading, error, refetch } = useAnalise('estatistica', classe);
  const r = data?.data;
  const e = r?.extra;
  return (
    <Estado loading={loading} error={error} refetch={refetch} vazio={r?.insufficientData ? 'Ainda não há notas lançadas.' : null}>
      {e && (
        <>
          <p className="ad-lede">
            A média ({fmt(e.geral.media, '%')}) e a mediana ({fmt(e.geral.mediana, '%')}) mostram o centro; o desvio padrão
            ({fmt(e.geral.desvio_padrao, ' pp')}) mostra quanto os alunos se afastam dele. Valores em {e.unidade}.
          </p>
          <Cartoes cards={r.cards} />
          <div className="ad-grid-2">
            <Card title="Distribuição das médias dos alunos">
              <div className="ad-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={e.distribuicao}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={CHART_GRID} />
                    <XAxis dataKey="etiqueta" tick={{ fontSize: 12 }} interval={0} angle={-20} textAnchor="end" height={60} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(v) => [`${v} aluno(s)`, 'Alunos']} />
                    <Bar dataKey="alunos" radius={[4, 4, 0, 0]}>
                      {e.distribuicao.map((d, i) => <Cell key={d.faixa} fill={i < 2 ? CHART_COLORS[3] : CHART_PRIMARY} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card title="Por classe">
              <DataTable
                keyField="id"
                rows={e.por_classe}
                columns={[
                  { key: 'nome', label: 'Classe' },
                  { key: 'n', label: 'Alunos' },
                  { key: 'media', label: 'Média', render: (x) => fmt(x.media, '%') },
                  { key: 'mediana', label: 'Mediana', render: (x) => fmt(x.mediana, '%') },
                  { key: 'desvio_padrao', label: 'Desvio', render: (x) => fmt(x.desvio_padrao, ' pp') },
                ]}
              />
            </Card>
          </div>
          <Card title="Por turma">
            <DataTable
              keyField="id"
              rows={e.por_turma}
              columns={[
                { key: 'nome', label: 'Turma', render: (x) => <>{x.nome} {x.heterogenea && <Badge tone="warning">heterogénea</Badge>}</> },
                { key: 'n', label: 'Alunos', sortable: true },
                { key: 'media', label: 'Média', sortable: true, render: (x) => fmt(x.media, '%') },
                { key: 'mediana', label: 'Mediana', sortable: true, render: (x) => fmt(x.mediana, '%') },
                { key: 'desvio_padrao', label: 'Desvio padrão', sortable: true, render: (x) => fmt(x.desvio_padrao, ' pp') },
                { key: 'minimo', label: 'Mín.–máx.', render: (x) => `${fmt(x.minimo)}–${fmt(x.maximo)}` },
                { key: 'com_negativas_pct', label: 'Com negativas', sortable: true, render: (x) => fmt(x.com_negativas_pct, '%') },
              ]}
            />
          </Card>
          <Card title="Por disciplina (da mais fraca para a mais forte)">
            <DataTable
              keyField="nome"
              rows={e.por_disciplina}
              columns={[
                { key: 'nome', label: 'Disciplina' },
                { key: 'n', label: 'Alunos' },
                { key: 'media', label: 'Média', render: (x) => fmt(x.media, '%') },
                { key: 'desvio_padrao', label: 'Desvio', render: (x) => fmt(x.desvio_padrao, ' pp') },
                { key: 'negativas_pct', label: 'Negativas', render: (x) => fmt(x.negativas_pct, '%') },
              ]}
            />
          </Card>
        </>
      )}
    </Estado>
  );
}

// ---------------------------------------------------------------------------

function Diagnostico({ classe }) {
  const { data, loading, error, refetch } = useAnalise('diagnostico', classe);
  const r = data?.data;
  const d = r?.extra;
  const f = d?.faltas_vs_media;
  return (
    <Estado loading={loading} error={error} refetch={refetch} vazio={r?.insufficientData ? 'Ainda não há notas lançadas.' : null}>
      {d && (
        <>
          <Cartoes cards={r.cards} />
          <div className="ad-grid-2">
            <Card title="Faltas injustificadas × média do aluno">
              <p className="ad-nota">
                r = {fmtR(f.r)} ({f.forca}{f.significativa ? ', estatisticamente relevante' : ''}) · {f.n} alunos.
                Quem tem faltas injustificadas tem média de {fmt(f.media_com_faltas_pct, '%')}; quem não tem, {fmt(f.media_sem_faltas_pct, '%')}.
              </p>
              <div className="ad-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 8, right: 12, bottom: 24, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                    <XAxis type="number" dataKey="faltas" name="Faltas injustificadas" tick={{ fontSize: 12 }} label={{ value: 'Faltas injustificadas', position: 'insideBottom', offset: -12, fontSize: 12 }} allowDecimals={false} />
                    <YAxis type="number" dataKey="media_pct" name="Média" unit="%" tick={{ fontSize: 12 }} domain={[0, 100]} />
                    <ZAxis range={[48, 48]} />
                    <ReferenceLine y={50} stroke={CHART_COLORS[3]} strokeDasharray="4 4" />
                    <Tooltip cursor={{ strokeDasharray: '3 3' }} formatter={(v, n) => [n === 'Média' ? `${v}%` : v, n]} labelFormatter={() => ''} />
                    <Scatter data={f.pontos} fill={CHART_PRIMARY} fillOpacity={0.7} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <p className="ad-nota">{d.nota}</p>
            </Card>
            <Card title="Disciplinas que concentram as negativas">
              <DataTable
                keyField="disciplina"
                rows={d.disciplinas}
                emptyMessage="Sem negativas"
                columns={[
                  { key: 'disciplina', label: 'Disciplina' },
                  { key: 'negativas', label: 'Negativas' },
                  { key: 'quota_pct', label: 'Parte do total', render: (x) => fmt(x.quota_pct, '%') },
                ]}
              />
            </Card>
          </div>
          <Card title="Cada turma comparada com as outras turmas da mesma classe">
            <p className="ad-nota">«z» mede a diferença em desvios padrão; |z| ≥ 2 é uma diferença que dificilmente é acaso.</p>
            <DataTable
              keyField="turma"
              rows={d.turmas}
              columns={[
                { key: 'turma', label: 'Turma' },
                { key: 'alunos', label: 'Alunos' },
                { key: 'media_pct', label: 'Média', render: (x) => fmt(x.media_pct, '%') },
                { key: 'media_outras_turmas_pct', label: 'Outras turmas', render: (x) => fmt(x.media_outras_turmas_pct, '%') },
                { key: 'diferenca_pp', label: 'Diferença', render: (x) => fmt(x.diferenca_pp, ' pp') },
                { key: 'z', label: 'z', render: (x) => fmt(x.z) },
                { key: 'leitura', label: 'Leitura', render: (x) => <Badge tone={x.leitura.startsWith('abaixo') ? 'danger' : x.leitura.startsWith('acima') ? 'success' : 'neutral'}>{x.leitura}</Badge> },
              ]}
            />
          </Card>
        </>
      )}
    </Estado>
  );
}

// ---------------------------------------------------------------------------

function Cenarios({ classe, disciplinas }) {
  const [form, setForm] = useState({ tipo: 'recuperar_negativas', max_negativas: '1', disciplina: '', valores: '2', percentagem: '50' });
  const [estado, setEstado] = useState({ loading: false, erro: null, resultado: null });
  const muda = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const simular = async (e) => {
    e.preventDefault();
    setEstado({ loading: true, erro: null, resultado: null });
    try {
      const body = { tipo: form.tipo, ...(classe !== '' ? { classe } : {}) };
      if (form.tipo === 'recuperar_negativas') body.max_negativas = Number(form.max_negativas);
      if (form.tipo === 'subir_disciplina') { body.disciplina = form.disciplina; body.valores = Number(form.valores); }
      if (form.tipo === 'reduzir_negativas_pct') body.percentagem = Number(form.percentagem);
      const { data } = await api.post('/assistants/bi/analise/cenario', body);
      setEstado({ loading: false, erro: null, resultado: data.data });
    } catch (err) {
      setEstado({ loading: false, erro: err.response?.data?.message || 'Não foi possível simular.', resultado: null });
    }
  };

  const s = estado.resultado?.extra;
  const linhas = s ? [
    { k: 'media_geral_pct', label: 'Média geral', suf: '%' },
    { k: 'com_negativas_pct', label: 'Alunos com negativas', suf: '%' },
    { k: 'transitariam_pct', label: 'Transitariam sem negativas', suf: '%' },
    { k: 'recurso', label: 'Com direito a recurso', suf: '' },
    { k: 'sem_direito_recurso', label: 'Sem direito a recurso', suf: '' },
  ] : [];

  return (
    <>
      <Card title="Hipótese">
        <form className="ad-form" onSubmit={simular}>
          <FormField label="Cenário">
            <Select value={form.tipo} onChange={muda('tipo')}>
              <option value="recuperar_negativas">Alunos com poucas negativas recuperam-nas</option>
              <option value="reduzir_negativas_pct">Uma percentagem dos alunos com negativas recupera</option>
              <option value="subir_disciplina">A média de uma disciplina sobe</option>
            </Select>
          </FormField>
          {form.tipo === 'recuperar_negativas' && (
            <FormField label="Até quantas negativas">
              <Select value={form.max_negativas} onChange={muda('max_negativas')}>
                {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </FormField>
          )}
          {form.tipo === 'reduzir_negativas_pct' && (
            <FormField label="Percentagem dos alunos com negativas (%)">
              <Input type="number" min="0" max="100" value={form.percentagem} onChange={muda('percentagem')} />
            </FormField>
          )}
          {form.tipo === 'subir_disciplina' && (
            <>
              <FormField label="Disciplina">
                <Select value={form.disciplina} onChange={muda('disciplina')} required>
                  <option value="">Escolher…</option>
                  {disciplinas.map((d) => <option key={d} value={d}>{d}</option>)}
                </Select>
              </FormField>
              <FormField label="Valores a subir (escala 0–20)" hint="Na escala 0–10 sobe metade.">
                <Input type="number" min="0.5" max="10" step="0.5" value={form.valores} onChange={muda('valores')} />
              </FormField>
            </>
          )}
          <div className="ad-form-acoes"><Button type="submit" variant="primary" loading={estado.loading} icon={<FlaskConical size={16} />}>Simular</Button></div>
        </form>
      </Card>
      {estado.erro && <div className="alert alert-error" role="alert">{estado.erro}</div>}
      {s && (
        <Card title="Resultado">
          <p className="ad-lede"><strong>{s.cenario.descricao}</strong> Alunos afectados: {s.alunos_afectados}.</p>
          <div className="table-container">
            <table className="table ad-cenario-tabela">
              <thead><tr><th>Indicador</th><th>Agora</th><th>No cenário</th><th>Diferença</th></tr></thead>
              <tbody>
                {linhas.map((l) => {
                  const dif = s.depois[l.k] - s.antes[l.k];
                  return (
                    <tr key={l.k}>
                      <td data-label="Indicador">{l.label}</td>
                      <td data-label="Agora">{fmt(s.antes[l.k], l.suf)}</td>
                      <td data-label="No cenário"><strong>{fmt(s.depois[l.k], l.suf)}</strong></td>
                      <td data-label="Diferença">{dif > 0 ? '+' : ''}{fmt(dif, l.suf ? ' pp' : '')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="ad-nota">{s.nota}</p>
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

function Impacto() {
  const { data, loading, error, refetch } = useFetch((signal) => api.get('/assistants/bi/analise/impacto', { signal }), []);
  const r = data?.data;
  const g = r?.global;
  return (
    <Estado loading={loading} error={error} refetch={refetch} vazio={r && !r.decisoes.length ? 'Ainda não foram enviados alertas de risco. Os alertas preparam-se no painel da direcção (Dashboard).' : null}>
      {r && r.decisoes.length > 0 && (
        <>
          <p className="ad-lede">
            Quando a direcção envia um alerta, o sistema guarda o estado dos alunos abrangidos e dos restantes. Aqui compara-se esse momento com hoje.
          </p>
          {g?.tratados ? (
            <div className="stats-grid ad-cards">
              <StatCard tone="castanho" variant="quiet" label="Alunos abrangidos" value={g.tratados.alunos} />
              <StatCard tone="castanho" variant="quiet" label="Média dos abrangidos (antes → hoje)" value={`${fmt(g.tratados.media_antes_pct, '%')} → ${fmt(g.tratados.media_agora_pct, '%')}`} />
              <StatCard tone="verde" variant="quiet" label="Deixaram de ter negativas" value={`${g.tratados.recuperaram} de ${g.tratados.com_negativas_antes}`} />
              {g.referencia && <StatCard tone="castanho" variant="quiet" label="Variação dos restantes" value={fmt(g.referencia.variacao_pp, ' pp')} />}
              {g.efeito_estimado_pp !== null && <StatCard tone={g.efeito_estimado_pp >= 0 ? 'verde' : 'vermelho'} variant="quiet" label="Diferença face aos restantes" value={fmt(g.efeito_estimado_pp, ' pp')} hint={g.leitura} />}
            </div>
          ) : <p className="ad-nota">As decisões listadas foram enviadas antes de existir a medição de impacto.</p>}
          <Card title="Por alerta enviado">
            <DataTable
              keyField="id"
              rows={r.decisoes}
              columns={[
                { key: 'destinatario', label: 'Destinatário' },
                { key: 'enviado_em', label: 'Enviado', cellClassName: 'ad-nowrap', render: (x) => new Date(x.enviado_em).toLocaleDateString('pt-PT') },
                { key: 'abr', label: 'Abrangidos', render: (x) => x.tratados ? x.tratados.alunos : '—' },
                { key: 'var', label: 'Variação abrangidos', render: (x) => x.tratados ? fmt(x.tratados.variacao_pp, ' pp') : '—' },
                { key: 'ref', label: 'Variação restantes', render: (x) => x.referencia ? fmt(x.referencia.variacao_pp, ' pp') : '—' },
                { key: 'rec', label: 'Recuperaram', render: (x) => x.tratados ? `${x.tratados.recuperaram}/${x.tratados.com_negativas_antes}` : '—' },
                { key: 'leitura', label: 'Leitura', render: (x) => x.leitura },
              ]}
            />
            <p className="ad-nota">{r.nota}</p>
          </Card>
        </>
      )}
    </Estado>
  );
}

// ---------------------------------------------------------------------------

function Previsao({ classe }) {
  const { data, loading, error, refetch } = useAnalise('previsao', classe);
  const r = data?.data;
  const m = r?.extra;
  return (
    <Estado loading={loading} error={error} refetch={refetch} vazio={m && !m.disponivel ? m.motivo : null}>
      {m && m.disponivel && (
        <>
          <div className="alert alert-info ad-aviso" role="note">
            <AlertTriangle size={16} aria-hidden="true" />
            <span><strong>Experimental.</strong> Estimativa estatística para priorizar a atenção, não para decidir sobre um aluno. Treino: {m.treino} → {m.alvo}.</span>
          </div>
          <Cartoes cards={r.cards} />
          <div className="ad-grid-2">
            <Card title="Qualidade do modelo (validação cruzada)">
              <div className="table-container">
                <table className="table">
                  <thead><tr><th>Medida</th><th>Modelo</th><th>Regra simples</th></tr></thead>
                  <tbody>
                    {[['Exactidão', 'exactidao'], ['Precisão', 'precisao'], ['Sensibilidade', 'sensibilidade'], ['F1', 'f1']].map(([l, k]) => (
                      <tr key={k}><td data-label="Medida">{l}</td><td data-label="Modelo">{pct3(m.validacao[k])}</td><td data-label="Regra simples">{pct3(m.regra_simples[k])}</td></tr>
                    ))}
                    <tr><td data-label="Medida">AUC (ordenação do risco)</td><td data-label="Modelo">{pct3(m.validacao.auc)}</td><td data-label="Regra simples">—</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="ad-nota">Regra simples: «{m.regra_simples.descricao}». Taxa base: {fmt(m.taxa_base_pct, '%')} dos alunos tiveram negativa.</p>
            </Card>
            <Card title="O que pesa na previsão">
              <DataTable
                keyField="variavel"
                rows={m.coeficientes}
                columns={[
                  { key: 'variavel', label: 'Variável' },
                  { key: 'odds_ratio_por_dp', label: 'Efeito (odds ratio)', render: (x) => (x.peso === 0 ? 'sem variação nos dados' : `${fmt(x.odds_ratio_por_dp)}×`) },
                ]}
              />
              <p className="ad-nota">Acima de 1 aumenta a probabilidade de negativa; abaixo de 1 diminui (por cada desvio padrão da variável).</p>
            </Card>
          </div>
          {m.previsao_proximo_trimestre && (
            <Card title={`Probabilidade de negativa no ${m.previsao_proximo_trimestre.trimestre}.º trimestre`}>
              <DataTable
                keyField="matricula_id"
                rows={m.previsao_proximo_trimestre.alunos.slice(0, 30)}
                columns={[
                  { key: 'aluno', label: 'Aluno' },
                  { key: 'turma', label: 'Turma' },
                  { key: 'probabilidade_pct', label: 'Probabilidade', render: (x) => <Badge tone={x.probabilidade_pct >= 70 ? 'danger' : x.probabilidade_pct >= 50 ? 'warning' : 'neutral'}>{fmt(x.probabilidade_pct, '%')}</Badge> },
                ]}
              />
            </Card>
          )}
          <Card title="Limitações">
            <ul className="ad-lista">{m.limitacoes.map((l) => <li key={l}>{l}</li>)}</ul>
          </Card>
        </>
      )}
    </Estado>
  );
}

// ---------------------------------------------------------------------------

function Modelo() {
  const { data, loading, error, refetch } = useAnalise('modelo', '');
  const r = data?.data;
  const e = r?.extra;
  const classes = e ? [...new Set(e.cubo.map((c) => c.classe))] : [];
  const celula = (classe, t) => e.cubo.find((c) => c.classe === classe && c.trimestre === t);
  return (
    <Estado loading={loading} error={error} refetch={refetch} vazio={r?.insufficientData ? 'As vistas do modelo analítico ainda não foram criadas. Execute a migração 007 (npm run migrate:ai).' : null}>
      {e && (
        <>
          <p className="ad-lede">A camada analítica organiza os dados operacionais num esquema em estrela: tabelas de factos (o que se mede) ligadas a dimensões (por onde se analisa). São vistas de leitura: não copiam nem alteram dados.</p>
          <div className="ad-estrela" aria-label="Esquema em estrela">
            <div className="ad-dim">bi_dim_aluno</div>
            <div className="ad-dim">bi_dim_turma</div>
            <div className="ad-facto">bi_fact_avaliacao<small>aluno × disciplina × trimestre</small></div>
            <div className="ad-dim">bi_dim_disciplina</div>
            <div className="ad-dim">bi_dim_tempo</div>
            <div className="ad-facto ad-facto--sec">bi_fact_assiduidade<small>aluno × disciplina × mês</small></div>
            <div className="ad-facto ad-facto--sec">bi_fact_matricula<small>matrícula e estado</small></div>
          </div>
          <div className="ad-grid-2">
            <Card title="Vistas">
              <DataTable
                keyField="vista"
                rows={e.vistas}
                columns={[
                  { key: 'vista', label: 'Vista', render: (x) => <code>{x.vista}</code> },
                  { key: 'tipo', label: 'Tipo' },
                  { key: 'linhas', label: 'Linhas', render: (x) => (x.disponivel ? fmt(x.linhas) : <Badge tone="danger">em falta</Badge>) },
                ]}
              />
            </Card>
            <Card title="Cubo: média por classe e trimestre (% da escala)">
              <div className="table-container">
                <table className="table ad-cubo">
                  <thead><tr><th>Classe</th><th>1.º trim.</th><th>2.º trim.</th><th>3.º trim.</th></tr></thead>
                  <tbody>
                    {classes.map((c) => (
                      <tr key={c}>
                        <td data-label="Classe">{c}.ª</td>
                        {[1, 2, 3].map((t) => {
                          const v = celula(c, t);
                          return <td key={t} data-label={`${t}.º trim.`} className={v ? (v.media_pct < 50 ? 'ad-cubo-neg' : '') : 'ad-cubo-vazio'}>{v ? fmt(v.media_pct, '%') : '—'}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </>
      )}
    </Estado>
  );
}

// ---------------------------------------------------------------------------

export default function AdminAnaliseDados() {
  const [seccao, setSeccao] = useState('estatistica');
  const [classe, setClasse] = useState('');
  const base = useAnalise('estatistica', '');
  const classes = base.data?.data?.extra?.por_classe || [];
  const disciplinas = (base.data?.data?.extra?.por_disciplina || []).map((d) => d.nome).sort((a, b) => a.localeCompare(b, 'pt'));
  const comFiltro = ['estatistica', 'diagnostico', 'cenarios', 'previsao'].includes(seccao);

  return (
    <div className="page-container ad-page">
      <PageHeader
        eyebrow="Business Intelligence"
        title="Análise de dados"
        subtitle="Estatística, diagnóstico, simulação de cenários, impacto das decisões e previsão, calculados com as notas e faltas do sistema."
        actions={comFiltro ? (
          <FormField label="Classe" className="ad-filtro">
            <Select value={classe} onChange={(e) => setClasse(e.target.value)}>
              <option value="">Todas</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </Select>
          </FormField>
        ) : null}
      />
      <Tabs label="Secções da análise de dados" value={seccao} onChange={setSeccao} items={SECCOES} />
      {seccao === 'estatistica' && <Estatistica classe={classe} />}
      {seccao === 'diagnostico' && <Diagnostico classe={classe} />}
      {seccao === 'cenarios' && <Cenarios classe={classe} disciplinas={disciplinas} />}
      {seccao === 'impacto' && <Impacto />}
      {seccao === 'previsao' && <Previsao classe={classe} />}
      {seccao === 'modelo' && <Modelo />}
    </div>
  );
}

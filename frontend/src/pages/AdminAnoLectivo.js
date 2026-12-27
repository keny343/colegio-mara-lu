import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Lock, ArrowRightLeft, Save } from 'lucide-react';
import api from '../services/api';
import { useFetch } from '../hooks/useFetch';
import {
  PageHeader, Tabs, Card, StatCard, Badge, Button, Select, Input, FormField, LoadingState, ErrorState, EmptyState, ConfirmDialog,
} from '../components/ui';
import Toast, { useToast } from '../components/Toast.js';
import { useMotivo } from '../components/MotivoModal';
import './AdminAnoLectivo.css';

const SECCOES = [
  { value: 'calendario', label: 'Calendário escolar', icon: <CalendarDays size={15} /> },
  { value: 'pautas', label: 'Fecho de pautas', icon: <Lock size={15} /> },
  { value: 'transicao', label: 'Transição de ano', icon: <ArrowRightLeft size={15} /> },
];
const NOMES_TRIM = { 1: '1.º trimestre', 2: '2.º trimestre', 3: '3.º trimestre' };

function SeletorAno({ ano, anos, onChange, id }) {
  const lista = Array.from(new Set([...(anos || []), ano].filter(Boolean))).sort((a, b) => b - a);
  return (
    <FormField label="Ano lectivo" htmlFor={id}>
      <Select id={id} value={ano || ''} onChange={(e) => onChange(Number(e.target.value))}>
        {lista.map((a) => <option key={a} value={a}>{a}</option>)}
      </Select>
    </FormField>
  );
}

// ---------------------------------------------------------------------------

function Calendario({ ano, setAno, showToast }) {
  const { data, loading, error, refetch } = useFetch(
    (signal) => api.get('/staff/calendario', { signal, params: ano ? { ano_letivo: ano } : undefined }), [ano]
  );
  const [form, setForm] = useState([]);
  const [aGuardar, setAGuardar] = useState(false);

  useEffect(() => {
    if (!data) return;
    if (!ano) setAno(data.ano_letivo);
    setForm([1, 2, 3].map((t) => {
      const l = (data.trimestres || []).find((x) => x.trimestre === t) || {};
      return { trimestre: t, data_inicio: l.data_inicio || '', data_fim: l.data_fim || '', prazo_notas: l.prazo_notas || '' };
    }));
  }, [data, ano, setAno]);

  const mudar = (t, campo, valor) => setForm((f) => f.map((l) => (l.trimestre === t ? { ...l, [campo]: valor } : l)));
  const guardar = async (e) => {
    e.preventDefault();
    setAGuardar(true);
    try {
      const r = await api.put('/admin/calendario', {
        ano_letivo: data.ano_letivo,
        trimestres: form.map((l) => ({ ...l, prazo_notas: l.prazo_notas || null })),
      });
      showToast(r.data?.message || 'Calendário guardado.', 'success');
      refetch();
    } catch (err) {
      showToast(err.response?.data?.message || 'Não foi possível guardar o calendário.', 'error');
    } finally {
      setAGuardar(false);
    }
  };

  if (loading && !data) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  return (
    <form onSubmit={guardar}>
      <div className="al-topo">
        <SeletorAno id="al-cal-ano" ano={data?.ano_letivo} anos={data?.anos} onChange={setAno} />
        <p className="al-lede">
          {data?.definido
            ? 'As datas servem para mostrar o trimestre a decorrer, avisar quando o prazo de lançamento termina e atribuir cada falta ao seu trimestre na previsão de risco.'
            : 'O calendário deste ano ainda não está definido. Sem ele, a previsão de risco não usa as faltas.'}
        </p>
      </div>
      <div className="al-cal-grid">
        {form.map((l) => {
          const s = (data?.trimestres || []).find((x) => x.trimestre === l.trimestre);
          return (
            <Card key={l.trimestre} className="al-cal-card">
              <h3 className="al-cal-titulo">
                {NOMES_TRIM[l.trimestre]}
                {s?.a_decorrer && <Badge tone="success">A decorrer</Badge>}
                {s?.prazo_terminado && <Badge tone="neutral">Prazo terminado</Badge>}
              </h3>
              <FormField label="Início *">
                <Input type="date" value={l.data_inicio} required onChange={(e) => mudar(l.trimestre, 'data_inicio', e.target.value)} />
              </FormField>
              <FormField label="Fim *">
                <Input type="date" value={l.data_fim} required onChange={(e) => mudar(l.trimestre, 'data_fim', e.target.value)} />
              </FormField>
              <FormField label="Prazo para lançar notas" hint="Opcional. Depois desta data a pauta aparece como fora de prazo.">
                <Input type="date" value={l.prazo_notas} onChange={(e) => mudar(l.trimestre, 'prazo_notas', e.target.value)} />
              </FormField>
            </Card>
          );
        })}
      </div>
      <div className="al-acoes">
        <Button type="submit" variant="primary" icon={<Save size={16} />} loading={aGuardar}>Guardar calendário</Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------

function EstadoCelula({ l }) {
  if (l.fechada) return <Badge tone="danger">Fechada</Badge>;
  if (l.trimestre !== 4 && l.prazo_terminado) return <Badge tone="warning">Aberta · fora de prazo</Badge>;
  return <Badge tone="success">Aberta</Badge>;
}

function Pautas({ ano, setAno, showToast }) {
  const { data, loading, error, refetch } = useFetch(
    (signal) => api.get('/admin/pautas-estado', { signal, params: ano ? { ano_letivo: ano } : undefined }), [ano]
  );
  const [confirmar, setConfirmar] = useState(null);
  const [aEnviar, setAEnviar] = useState(false);
  const [motivoModal, pedirMotivo] = useMotivo();

  useEffect(() => { if (data && !ano) setAno(data.ano_letivo); }, [data, ano, setAno]);

  const enviar = async (turma, l, accao, motivo) => {
    setAEnviar(true);
    try {
      const r = await api.post(`/staff/turmas/${turma.id}/pauta-fecho`, { trimestre: l.trimestre, accao, motivo });
      showToast(`${turma.nome}: ${r.data?.message}`, 'success');
      refetch();
    } catch (err) {
      showToast(err.response?.data?.message || 'Não foi possível alterar a pauta.', 'error');
    } finally {
      setAEnviar(false);
      setConfirmar(null);
    }
  };
  const reabrir = async (turma, l) => {
    const motivo = await pedirMotivo({
      titulo: `Reabrir ${l.trimestre === 4 ? 'a pauta final' : `a pauta do ${l.nome}`} — ${turma.nome}`,
      mensagem: 'As notas voltam a poder ser lançadas e alteradas. A reabertura fica registada.',
      confirmar: 'Reabrir',
    });
    if (motivo) enviar(turma, l, 'reabrir', motivo);
  };

  const totais = useMemo(() => {
    const t = { fechadas: 0, abertas: 0, fora: 0 };
    for (const turma of data?.turmas || []) {
      for (const l of turma.trimestres) {
        if (l.fechada) t.fechadas += 1; else t.abertas += 1;
        if (!l.fechada && l.trimestre !== 4 && l.prazo_terminado) t.fora += 1;
      }
    }
    return t;
  }, [data]);

  if (loading && !data) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const turmas = data?.turmas || [];
  return (
    <>
      {motivoModal}
      <div className="al-topo">
        <SeletorAno id="al-pautas-ano" ano={data?.ano_letivo} anos={data?.anos} onChange={setAno} />
        <p className="al-lede">
          Uma pauta fechada bloqueia o lançamento e a alteração das notas desse trimestre. A pauta final só fecha depois dos três trimestres
          e é exigida para a transição de ano. Só o administrador reabre, com motivo.
        </p>
      </div>
      <div className="stats-grid al-cards">
        <StatCard value={totais.fechadas} label="Pautas fechadas" tone="castanho" variant="quiet" />
        <StatCard value={totais.abertas} label="Pautas abertas" tone="castanho" variant="quiet" />
        <StatCard value={totais.fora} label="Abertas fora de prazo" tone="castanho" variant="quiet" />
      </div>
      {turmas.length === 0 ? <EmptyState title="Sem turmas neste ano lectivo" /> : (
        <div className="table-wrap">
          <table className="table al-pautas-tabela">
            <thead>
              <tr>
                <th>Turma</th>
                {[1, 2, 3].map((t) => <th key={t}>{NOMES_TRIM[t]}</th>)}
                <th>Pauta final</th>
              </tr>
            </thead>
            <tbody>
              {turmas.map((turma) => {
                const finalFechada = turma.trimestres.find((l) => l.trimestre === 4)?.fechada;
                const tresFechados = turma.trimestres.filter((l) => l.trimestre < 4).every((l) => l.fechada);
                return (
                  <tr key={turma.id}>
                    <td data-label="Turma"><strong>{turma.nome}</strong><div className="al-sub">{turma.serie_classe}.ª{turma.curso ? ` · ${turma.curso}` : ''}</div></td>
                    {turma.trimestres.map((l) => {
                      const podeFechar = !l.fechada && (l.trimestre !== 4 || tresFechados);
                      const podeReabrir = l.fechada && (l.trimestre === 4 || !finalFechada);
                      return (
                        <td key={l.trimestre} data-label={l.trimestre === 4 ? 'Pauta final' : NOMES_TRIM[l.trimestre]}>
                          <div className="al-celula">
                            <EstadoCelula l={l} />
                            {!l.fechada && l.notas_em_falta > 0 && <span className="al-sub">{l.notas_em_falta} por lançar</span>}
                            {podeFechar && (
                              <Button variant="outline" size="sm" disabled={aEnviar} onClick={() => setConfirmar({ turma, l })}
                                aria-label={`Fechar ${l.trimestre === 4 ? 'pauta final' : `pauta do ${l.nome}`} de ${turma.nome}`}>Fechar</Button>
                            )}
                            {podeReabrir && (
                              <Button variant="outline" size="sm" disabled={aEnviar} onClick={() => reabrir(turma, l)}
                                aria-label={`Reabrir ${l.trimestre === 4 ? 'pauta final' : `pauta do ${l.nome}`} de ${turma.nome}`}>Reabrir</Button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={!!confirmar}
        title={confirmar ? `Fechar ${confirmar.l.trimestre === 4 ? 'a pauta final' : `a pauta do ${confirmar.l.nome}`} — ${confirmar.turma.nome}?` : ''}
        message={confirmar ? `As notas deixam de poder ser lançadas ou alteradas.${confirmar.l.notas_em_falta > 0 ? ` Faltam ${confirmar.l.notas_em_falta} nota(s).` : ''}` : ''}
        variant="primary"
        confirmLabel="Fechar pauta"
        loading={aEnviar}
        onConfirm={() => enviar(confirmar.turma, confirmar.l, 'fechar')}
        onCancel={() => setConfirmar(null)}
      />
    </>
  );
}

// ---------------------------------------------------------------------------

const ACCOES = {
  transita: { label: 'Transita', tone: 'success' },
  repete: { label: 'Repete a classe', tone: 'warning' },
  conclui: { label: 'Conclui o curso', tone: 'success' },
  escolher_curso: { label: 'Escolher curso (10.ª)', tone: 'neutral' },
  pendente: { label: 'Pendente', tone: 'neutral' },
  feita: { label: 'Já tratado', tone: 'neutral' },
};
const APLICAVEIS = ['transita', 'repete', 'conclui'];

function Transicao({ ano, setAno, showToast }) {
  const { data, loading, error, refetch } = useFetch(
    (signal) => api.get('/admin/transicao', { signal, params: ano ? { ano_letivo: ano } : undefined }), [ano]
  );
  const [seleccao, setSeleccao] = useState({}); // matricula_id → { incluir, turma_destino_id }
  const [confirmar, setConfirmar] = useState(false);
  const [aEnviar, setAEnviar] = useState(false);

  useEffect(() => {
    if (!data) return;
    if (!ano) setAno(data.ano_letivo);
    const s = {};
    for (const t of data.turmas || []) {
      for (const a of t.alunos) {
        if (APLICAVEIS.includes(a.accao) && (a.accao === 'conclui' || a.turma_destino_id)) {
          s[a.matricula_id] = { incluir: true, turma_destino_id: a.turma_destino_id || null };
        }
      }
    }
    setSeleccao(s);
  }, [data, ano, setAno]);

  const destinos = data?.turmas_destino || [];
  const escolhidos = Object.entries(seleccao).filter(([, v]) => v.incluir);
  const aplicar = async () => {
    setAEnviar(true);
    try {
      const r = await api.post('/admin/transicao', {
        ano_letivo: data.ano_letivo,
        itens: escolhidos.map(([id, v]) => ({ matricula_id: Number(id), turma_destino_id: v.turma_destino_id })),
      });
      const rec = r.data?.recusados?.length ? ` ${r.data.recusados.length} aluno(s) ficaram por tratar.` : '';
      showToast(`${r.data?.message}${rec}`, 'success');
      refetch();
    } catch (err) {
      showToast(err.response?.data?.message || 'Não foi possível aplicar a transição.', 'error');
    } finally {
      setAEnviar(false);
      setConfirmar(false);
    }
  };

  if (loading && !data) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const r = data?.resumo || {};
  return (
    <>
      <div className="al-topo">
        <SeletorAno id="al-trans-ano" ano={data?.ano_letivo} anos={data?.anos} onChange={setAno} />
        <p className="al-lede">
          Proposta para {data?.ano_destino} calculada a partir da pauta final de cada turma de {data?.ano_letivo}. Só entram turmas com a
          pauta final fechada. Ao confirmar, cria-se a matrícula do ano seguinte e a de {data?.ano_letivo} fica concluída (as pautas antigas continuam consultáveis).
        </p>
      </div>
      <div className="stats-grid al-cards">
        <StatCard value={r.transita || 0} label="Transitam" tone="castanho" variant="quiet" />
        <StatCard value={r.repete || 0} label="Repetem a classe" tone="castanho" variant="quiet" />
        <StatCard value={r.conclui || 0} label="Concluem o curso" tone="castanho" variant="quiet" />
        <StatCard value={(r.pendente || 0) + (r.escolher_curso || 0)} label="Pendentes ou com escolha manual" tone="castanho" variant="quiet" />
        <StatCard value={r.feita || 0} label="Já tratados" tone="castanho" variant="quiet" />
      </div>
      {destinos.length === 0 && (
        <p className="al-aviso">Ainda não há turmas criadas para {data?.ano_destino}. Crie-as em Académico para poder transitar os alunos.</p>
      )}
      {(data?.turmas || []).map((t) => (
        <Card key={t.id} className="al-trans-turma">
          <div className="al-trans-topo">
            <h3>{t.nome} <span className="al-sub">{t.serie_classe}.ª{t.curso ? ` · ${t.curso}` : ''}</span></h3>
            {t.pauta_final_fechada ? <Badge tone="success">Pauta final fechada</Badge> : <Badge tone="neutral">Pauta final por fechar</Badge>}
          </div>
          {t.alunos.length === 0 ? <p className="al-sub">Sem alunos.</p> : !t.pauta_final_fechada && t.alunos.every((a) => a.accao === 'pendente' || a.accao === 'feita') ? (
            <p className="al-sub">{t.alunos.length} aluno(s). Feche a pauta final desta turma (separador «Fecho de pautas») para ver a proposta.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Incluir</th><th>Aluno</th><th>Proposta</th><th>Turma em {data.ano_destino}</th></tr></thead>
                <tbody>
                  {t.alunos.map((a) => {
                    const s = seleccao[a.matricula_id];
                    const aplicavel = APLICAVEIS.includes(a.accao);
                    const opcoes = destinos.filter((d) => (a.turmas_possiveis || []).includes(d.id));
                    return (
                      <tr key={a.matricula_id}>
                        <td data-label="Incluir">
                          <input
                            type="checkbox"
                            aria-label={`Incluir ${a.aluno_nome}`}
                            disabled={!aplicavel || (a.accao !== 'conclui' && !opcoes.length)}
                            checked={!!s?.incluir}
                            onChange={(e) => setSeleccao((x) => ({ ...x, [a.matricula_id]: { ...(x[a.matricula_id] || {}), incluir: e.target.checked } }))}
                          />
                        </td>
                        <td data-label="Aluno">{a.aluno_nome}</td>
                        <td data-label="Proposta">
                          <Badge tone={ACCOES[a.accao]?.tone || 'neutral'}>{ACCOES[a.accao]?.label || a.accao}</Badge>
                          {a.motivo && <div className="al-sub">{a.motivo}</div>}
                        </td>
                        <td data-label={`Turma em ${data.ano_destino}`}>
                          {aplicavel && a.accao !== 'conclui' && opcoes.length > 0 ? (
                            <Select
                              aria-label={`Turma de ${a.aluno_nome} em ${data.ano_destino}`}
                              value={s?.turma_destino_id || ''}
                              onChange={(e) => setSeleccao((x) => ({ ...x, [a.matricula_id]: { ...(x[a.matricula_id] || { incluir: true }), turma_destino_id: Number(e.target.value) } }))}
                            >
                              {opcoes.map((d) => <option key={d.id} value={d.id}>{d.nome} ({d.alunos} alunos)</option>)}
                            </Select>
                          ) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ))}
      <div className="al-acoes al-acoes-fixas">
        <span className="al-sub">{escolhidos.length} aluno(s) seleccionado(s)</span>
        <Button variant="primary" icon={<ArrowRightLeft size={16} />} disabled={!escolhidos.length} onClick={() => setConfirmar(true)}>
          Aplicar transição
        </Button>
      </div>
      <ConfirmDialog
        open={confirmar}
        title={`Aplicar a transição para ${data?.ano_destino}?`}
        message={`Vão ser criadas as matrículas de ${data?.ano_destino} e encerradas as de ${data?.ano_letivo} para ${escolhidos.length} aluno(s). Os painéis passam a mostrar o novo ano para estes alunos.`}
        variant="primary"
        confirmLabel="Aplicar"
        loading={aEnviar}
        onConfirm={aplicar}
        onCancel={() => setConfirmar(false)}
      />
    </>
  );
}

// ---------------------------------------------------------------------------

export default function AdminAnoLectivo() {
  const [seccao, setSeccao] = useState('calendario');
  const [ano, setAno] = useState(null);
  const { toast, showToast, clearToast } = useToast();
  return (
    <div className="page-container">
      {toast && <Toast message={toast.message} type={toast.type} onClose={clearToast} key={toast.key} />}
      <PageHeader
        eyebrow="Gestão académica"
        icon={<CalendarDays size={22} />}
        title="Ano lectivo"
        subtitle="Calendário dos trimestres, fecho das pautas e passagem dos alunos para o ano seguinte."
      />
      <Tabs items={SECCOES} value={seccao} onChange={setSeccao} label="Secções do ano lectivo" />
      <div className="al-conteudo" role="tabpanel">
        {seccao === 'calendario' && <Calendario ano={ano} setAno={setAno} showToast={showToast} />}
        {seccao === 'pautas' && <Pautas ano={ano} setAno={setAno} showToast={showToast} />}
        {seccao === 'transicao' && <Transicao ano={ano} setAno={setAno} showToast={showToast} />}
      </div>
    </div>
  );
}

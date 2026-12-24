import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  BookOpen, Clock, BarChart2, Bell, ChevronDown, ChevronUp,
  GraduationCap, CheckCircle, XCircle, AlertCircle
} from 'lucide-react';
import api from '../services/api';
import { TRIMESTRES, normalizarPeriodos, mediaTrimestre, mediaAnual } from '../utils/notasPeriodos';
import { turnoLabel } from '../utils/turnos';
import { LoadingState, EmptyState, ErrorState } from '../components/ui';
import './Portal.css';

const normalizeDia = (dia) => {
  const d = (dia || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace('-feira', '').trim();
  const map = { segunda: 'Segunda', terca: 'Terça', quarta: 'Quarta', quinta: 'Quinta', sexta: 'Sexta', sabado: 'Sábado' };
  return map[d] || dia;
};

const mediaColor = (m, notaMax = 20) => {
  if (m === null) return 'var(--color-text-subtle)';
  const v = parseFloat(m);
  const aprovacao = notaMax <= 10 ? 5 : 10;
  const atencao = notaMax <= 10 ? 4 : 7;
  if (v >= aprovacao) return 'var(--color-success-fg)';
  if (v >= atencao) return 'var(--color-warning-fg)';
  return 'var(--color-danger-fg)';
};

const RESULTADO_ANO = {
  aprovado: { texto: 'transita de classe', tom: 'bom' },
  aprovado_apos_recurso: { texto: 'transita (após recurso)', tom: 'bom' },
  recurso: { texto: 'vai a recurso', tom: 'atencao' },
  reprovado: { texto: 'não transita', tom: 'mau' },
  reprovado_apos_recurso: { texto: 'não transita (após recurso)', tom: 'mau' },
  incompleto: { texto: 'ainda não há', tom: 'neutro' },
};

export default function Portal() {
  const { user } = useAuth();
  const [matricula, setMatricula] = useState(null);
  const [aluno, setAluno] = useState(null);
  const [disciplinas, setDisciplinas] = useState([]);
  const [horarios, setHorarios] = useState([]);
  const [notas, setNotas] = useState([]);
  const [notasMeta, setNotasMeta] = useState({ limites: { min: 0, max: 20 }, serie_classe: null });
  const [notifs, setNotifs] = useState([]);
  const [resultadoAno, setResultadoAno] = useState(null);
  const [loading, setLoading] = useState(true);
  const [erroCarregar, setErroCarregar] = useState(null);
  const [openSection, setOpenSection] = useState(() => ({
    notas: true,
    // No ecrã largo o horário ocupa o espaço ao lado das disciplinas; no telemóvel começa fechado.
    horarios: !(typeof window !== 'undefined' && window.matchMedia?.('(max-width: 900px)').matches),
  }));

  const carregar = () => {
    setLoading(true);
    setErroCarregar(null);
    // Resultado do ano (pauta final): à parte, não bloqueia o portal.
    api.get('/aluno/resultado-final').then((r) => setResultadoAno(r.data || null)).catch(() => setResultadoAno(null));
    Promise.allSettled([
      api.get('/aluno/matricula'),
      api.get('/aluno/disciplinas'),
      api.get('/aluno/horarios'),
      api.get('/aluno/notas'),
      api.get('/notificacoes'),
    ]).then(([matRes, discRes, horRes, notasRes, notifRes]) => {
      const falhas = [matRes, discRes, horRes, notasRes, notifRes].filter(r => r.status === 'rejected').length;
      if (matRes.status === 'fulfilled') {
        setMatricula(matRes.value.data.matricula || null);
        setAluno(matRes.value.data.aluno || null);
      }
      if (discRes.status === 'fulfilled') setDisciplinas(discRes.value.data);
      if (horRes.status === 'fulfilled') setHorarios(horRes.value.data);
      if (notasRes.status === 'fulfilled') {
        const nd = notasRes.value.data;
        if (Array.isArray(nd)) {
          setNotas(nd);
        } else {
          setNotas(nd.notas || []);
          setNotasMeta({
            limites: nd.limites || { min: 0, max: 20 },
            serie_classe: nd.serie_classe,
            media_geral: nd.media_geral,
          });
        }
      }
      if (notifRes.status === 'fulfilled') setNotifs(notifRes.value.data.filter(n => !n.lida).slice(0, 3));
      if (falhas > 0 && falhas === 5) setErroCarregar({ total: true });
      else if (falhas > 0) setErroCarregar({ parcial: falhas });
    }).finally(() => setLoading(false));
  };

  useEffect(() => { carregar(); }, []);

  const toggle = (key) => setOpenSection(s => ({ ...s, [key]: !s[key] }));

  if (loading) return <LoadingState />;

  if (erroCarregar?.total) return <ErrorState error={new Error('Não foi possível carregar o portal.')} onRetry={carregar} />;

  const primeiroNome = (user?.nome || aluno?.nome || '').split(' ')[0];
  const notaMax = notasMeta.limites?.max ?? (notasMeta.serie_classe != null && notasMeta.serie_classe <= 6 ? 10 : 20);

  const renderNota = (valor) => (
    valor !== undefined && valor !== null && valor !== ''
      ? <span className="portal-nota" style={{ color: mediaColor(valor, notaMax) }}>{parseFloat(valor).toFixed(1)}</span>
      : <span className="portal-nota portal-nota--vazio">—</span>
  );

  const renderMediaBadge = (media) => (
    media != null
      ? <span className="portal-media-badge" style={{ background: mediaColor(media, notaMax) + '20', color: mediaColor(media, notaMax) }}>{media}</span>
      : <span className="portal-nota portal-nota--vazio">—</span>
  );

  return (
    <div className="page-container">

      {/* Boas-vindas */}
      <div className="portal-hero">
        <div className="portal-hero-inner">
          <div className="portal-avatar">
            <GraduationCap size={26} color="white" />
          </div>
          <div>
            <h1 className="portal-hero-titulo">Olá, {primeiroNome}</h1>
            <p className="portal-hero-sub">Bem-vindo ao teu portal académico</p>
          </div>
        </div>

        {!matricula && !loading && (
          <div className="alert alert-info portal-hero-alert">
            Ainda não tem matrícula numa turma. Após aprovação da inscrição, o colégio irá associá-lo a uma turma — então verá aqui horários, disciplinas e notas.
          </div>
        )}

        {matricula && (
          <div className="portal-chips">
            {[
              { label: 'Turma', value: matricula.turma_nome },
              { label: 'Classe', value: matricula.serie_classe + 'ª classe' },
              { label: 'Turno', value: turnoLabel(matricula.turno) },
              matricula.curso_nome ? { label: 'Curso', value: matricula.curso_nome } : null,
              { label: 'Ano Letivo', value: matricula.ano_letivo },
            ].filter(Boolean).map((item, i) => (
              <div key={i} className="portal-chip">
                <span className="portal-chip-label">{item.label}: </span>
                <strong>{item.value}</strong>
              </div>
            ))}
          </div>
        )}
      </div>

      {erroCarregar?.parcial && (
        <div className="alert alert-error" role="alert">
          Não foi possível carregar {erroCarregar.parcial} de 5 secções.{' '}
          <button type="button" className="alert-close" onClick={carregar}>Tentar novamente</button>
        </div>
      )}

      {/* Notificações não lidas */}
      {notifs.length > 0 && (
        <div className="card portal-notifs">
          <div className="portal-section-head">
            <Bell size={18} className="portal-icone-laranja" />
            <h3 className="portal-section-titulo">Notificações recentes</h3>
          </div>
          {notifs.map(n => (
            <div key={n.id} className="portal-notif-item">
              <span className="portal-notif-icone">
                {n.tipo === 'aprovada' ? <CheckCircle size={14} color="var(--color-success-fg)" /> :
                  n.tipo === 'rejeitada' ? <XCircle size={14} color="var(--color-danger-fg)" /> :
                    <AlertCircle size={14} color="var(--color-warning-fg)" />}
              </span>
              <span>{n.mensagem}</span>
            </div>
          ))}
        </div>
      )}

      <div className="portal-grid">

        {/* Disciplinas */}
        <div className="card portal-col">
          <div className="portal-section-head">
            <div className="portal-icone">
              <BookOpen size={20} color="var(--color-ink)" />
            </div>
            <h3 className="portal-section-titulo">As minhas disciplinas</h3>
            <span className="portal-contador">{disciplinas.length}</span>
          </div>
          {disciplinas.length === 0 ? (
            <EmptyState icon={<BookOpen size={36} />} title="Nenhuma disciplina ainda" message="Nenhuma disciplina registada até ao momento." />
          ) : (
            <div className="portal-lista">
              {disciplinas.map((d, i) => (
                <div key={i} className="portal-lista-item">
                  <span className="portal-lista-nome">{d.disciplina}</span>
                  {d.professor && (
                    <span className="portal-lista-professor">
                      {d.professor.split(' ').slice(0, 2).join(' ')}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Horários */}
        <div className={`card portal-col${openSection.horarios ? '' : ' portal-col--fechado'}`}>
          <button
            type="button"
            onClick={() => toggle('horarios')}
            aria-expanded={!!openSection.horarios}
            className="portal-section-head portal-section-head--click"
          >
            <span className="portal-icone" aria-hidden="true">
              <Clock size={20} color="var(--color-ink)" />
            </span>
            <span className="portal-section-titulo">Horários</span>
            <span className="portal-chevron" aria-hidden="true">
              {openSection.horarios ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </span>
          </button>
          {!openSection.horarios && (
            <p className="portal-section-resumo">
              {horarios.length === 0
                ? 'Horário ainda não publicado.'
                : `${horarios.length} aula${horarios.length === 1 ? '' : 's'} por semana · toque para ver`}
            </p>
          )}
          {openSection.horarios && (
            horarios.length === 0 ? (
              <EmptyState compact icon={<Clock size={28} />} title="Horário não publicado" message="Quando a escola publicar o horário da tua turma, aparece aqui." />
            ) : (
              <div className="portal-horarios">
                {Object.entries(
                  horarios.reduce((acc, h) => {
                    const dia = normalizeDia(h.dia_semana);
                    if (!acc[dia]) acc[dia] = [];
                    acc[dia].push(h);
                    return acc;
                  }, {})
                ).map(([dia, aulas]) => (
                  <div key={dia}>
                    <div className="portal-dia">{dia}</div>
                    {aulas.map((a, i) => (
                      <div key={i} className="portal-aula">
                        <span className="portal-aula-nome">{a.disciplina}</span>
                        <span className="portal-aula-hora">
                          {a.hora_inicio ? a.hora_inicio.slice(0, 5) : ''}–{a.hora_fim ? a.hora_fim.slice(0, 5) : ''}
                          {a.sala ? ` · ${/^sala\b/i.test(String(a.sala).trim()) ? a.sala : `Sala ${a.sala}`}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </div>

      {/* Notas e Médias */}
      <div className="card portal-notas">
        <button
          type="button"
          onClick={() => toggle('notas')}
          aria-expanded={!!openSection.notas}
          className="portal-section-head portal-section-head--click"
        >
          <span className="portal-icone" aria-hidden="true">
            <BarChart2 size={20} color="var(--color-ink)" />
          </span>
          <span className="portal-section-titulo">Notas e Médias</span>
          <span className="portal-chevron" aria-hidden="true">
            {openSection.notas ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </span>
        </button>
        {openSection.notas && (
          notas.length === 0 ? (
            <EmptyState icon={<BarChart2 size={36} />} title="Sem notas ainda" message="Ainda não foram lançadas notas." />
          ) : (
            <>
            {notasMeta.media_geral != null && (
              <p className="portal-media-geral">
                Média geral: <strong style={{ color: mediaColor(notasMeta.media_geral, notaMax) }}>{notasMeta.media_geral}</strong>
                <span className="portal-media-geral-hint"> (média das médias por disciplina)</span>
              </p>
            )}
            {resultadoAno?.resultado && (
              <p className={`portal-resultado-ano portal-resultado-ano--${RESULTADO_ANO[resultadoAno.resultado]?.tom || 'neutro'}`} role="status">
                <strong>Resultado do ano: {RESULTADO_ANO[resultadoAno.resultado]?.texto || resultadoAno.resultado}</strong>
                {resultadoAno.resultado === 'incompleto'
                  ? ` — ainda faltam notas${resultadoAno.disciplinas_incompletas?.length ? ` em ${resultadoAno.disciplinas_incompletas.join(', ')}` : ''}.`
                  : resultadoAno.motivo ? ` — ${resultadoAno.motivo}` : ''}
              </p>
            )}
            {TRIMESTRES.map((trim) => (
              <div key={trim.id} className="portal-trimestre">
                <h4 className="portal-trimestre-titulo">{trim.titulo}</h4>
                <div className="table-container">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Disciplina</th>
                        <th className="portal-th-centro">1ª Parcial</th>
                        <th className="portal-th-centro">Prova trimestral</th>
                        <th className="portal-th-centro">Média do trimestre</th>
                      </tr>
                    </thead>
                    <tbody>
                      {notas.map((d, i) => {
                        const p = normalizarPeriodos(d.periodos);
                        const mediaTri = mediaTrimestre(p, trim.parcial, trim.trimestral);
                        return (
                          <tr key={i}>
                            <td className="portal-td-nome">{d.disciplina}</td>
                            <td className="portal-th-centro" data-label="1ª Parcial">{renderNota(p[trim.parcial])}</td>
                            <td className="portal-th-centro" data-label="Prova trimestral">{renderNota(p[trim.trimestral])}</td>
                            <td className="portal-th-centro" data-label="Média do trimestre">{renderMediaBadge(mediaTri)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            <div className="table-container">
              <h4 className="portal-trimestre-titulo">Média anual por disciplina</h4>
              <table className="table">
                <thead>
                  <tr>
                    <th>Disciplina</th>
                    <th className="portal-th-centro">Média anual</th>
                  </tr>
                </thead>
                <tbody>
                  {notas.map((d, i) => {
                    const p = normalizarPeriodos(d.periodos);
                    const media = d.media ?? mediaAnual(p);
                    return (
                      <tr key={i}>
                        <td className="portal-td-nome">{d.disciplina}</td>
                        <td className="portal-th-centro" data-label="Média anual">{renderMediaBadge(media)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )
        )}
      </div>
    </div>
  );
}

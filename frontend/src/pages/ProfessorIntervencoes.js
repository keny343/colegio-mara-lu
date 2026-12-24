import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardCheck, RefreshCw, AlertCircle, CheckCircle2,
  PlayCircle, BookOpen, GraduationCap,
} from 'lucide-react';
import api from '../services/api';
import './ProfessorIntervencoes.css';
import { PageHeader } from '../components/ui';

const STATUS_LABELS = {
  open: 'Por iniciar',
  in_progress: 'Em análise',
  completed: 'Concluída após verificação',
  requires_review: 'Requer revisão administrativa',
};

const PERIOD_LABELS = {
  '1PP': 'Avaliação parcial — 1.º trimestre',
  '1PT': 'Avaliação trimestral — 1.º trimestre',
  '2PP': 'Avaliação parcial — 2.º trimestre',
  '2PT': 'Avaliação trimestral — 2.º trimestre',
  '3PP': 'Avaliação parcial — 3.º trimestre',
  '3PT': 'Avaliação trimestral — 3.º trimestre',
};

export default function ProfessorIntervencoes() {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [startingId, setStartingId] = useState(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadTasks = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const response = await api.get('/professor/intervention-tasks');
      setTasks(Array.isArray(response.data?.data) ? response.data.data : []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível carregar as tarefas atribuídas.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const startTask = async (task) => {
    setStartingId(task.id);
    setError('');
    setFeedback('');
    try {
      await api.patch('/professor/intervention-tasks/' + task.id + '/start');
      setFeedback('Tarefa iniciada. Consulte a pauta e registe apenas avaliações efectivamente realizadas.');
      await loadTasks(true);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível iniciar esta tarefa.');
    } finally {
      setStartingId(null);
    }
  };

  const inProgress = tasks.filter((task) => task.status === 'in_progress').length;
  const open = tasks.filter((task) => task.status === 'open').length;
  const completed = tasks.filter((task) => task.status === 'completed').length;
  const pendingAssessments = tasks.reduce((sum, task) => sum + Number(task.pending_students || 0), 0);

  return (
    <div className="page-container professor-interventions">
      <PageHeader
        icon={<ClipboardCheck size={23} />}
        title="Tarefas de intervenção"
        subtitle="Acompanhe as regularizações de avaliações atribuídas às suas turmas e disciplinas."
        actions={(
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => loadTasks(true)}
          disabled={loading || refreshing}
        >
          <RefreshCw size={15} className={refreshing ? 'prof-intervention-spin' : ''} />
          Actualizar
        </button>
        )}
      />

      <div className="prof-intervention-note">
        <AlertCircle size={18} />
        <p>Esta área organiza avaliações pendentes. Iniciar uma tarefa não altera notas nem a marca como concluída. A conclusão só é confirmada quando os lançamentos reais são verificados pelo administrador.</p>
      </div>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {feedback && <div className="alert alert-success" role="status">{feedback}</div>}

      {!loading && !error && (
        <div className="prof-intervention-stats">
          <div><strong>{tasks.length}</strong><span>Tarefas atribuídas</span></div>
          <div><strong>{open}</strong><span>Por iniciar</span></div>
          <div><strong>{inProgress}</strong><span>Em análise</span></div>
          <div><strong>{completed}</strong><span>Verificadas</span></div>
          <div><strong>{pendingAssessments}</strong><span>Lançamentos pendentes</span></div>
        </div>
      )}

      {loading ? (
        <div className="prof-intervention-state">A carregar tarefas...</div>
      ) : tasks.length === 0 ? (
        <div className="prof-intervention-empty">
          <CheckCircle2 size={34} />
          <strong>Não existem tarefas atribuídas neste momento.</strong>
          <p>Quando a administração autorizar um plano e lhe atribuir tarefas, elas aparecerão aqui.</p>
        </div>
      ) : (
        <div className="prof-intervention-list">
          {tasks.map((task) => (
            <article className="prof-intervention-card" key={task.id}>
              <div className="prof-intervention-card-head">
                <div>
                  <span className="prof-intervention-eyebrow">Trimestre {task.trimestre}</span>
                  <h3>{task.turma} · {task.disciplina}</h3>
                  <p>{task.classe === 0 ? 'Pré-escolar' : task.classe + '.ª classe'}{task.curso ? ' · ' + task.curso : ''}</p>
                </div>
                <span className={'prof-intervention-status ' + task.status}>
                  {STATUS_LABELS[task.status] || task.status}
                </span>
              </div>

              <div className="prof-intervention-task-details">
                <div>
                  <span>Tipo de avaliação</span>
                  <strong>{PERIOD_LABELS[task.periodo_code] || task.periodo_code}</strong>
                </div>
                <div>
                  <span>Lançamentos em falta</span>
                  <strong>{task.pending_students}</strong>
                </div>
                <div>
                  <span>Registos inicialmente identificados</span>
                  <strong>{task.initial_pending_students}</strong>
                </div>
              </div>

              <div className="prof-intervention-card-footer">
                <small>Plano executado em {task.executed_at ? new Date(task.executed_at).toLocaleString('pt-PT') : '—'}</small>
                <div>
                  {task.status === 'open' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => startTask(task)}
                      disabled={startingId !== null}
                    >
                      <PlayCircle size={15} />
                      {startingId === task.id ? 'A iniciar...' : 'Iniciar análise'}
                    </button>
                  )}
                  {task.status === 'in_progress' && (
                    <Link to="/professor/notas" className="btn btn-primary btn-sm">
                      <BookOpen size={15} /> Consultar pauta e lançar notas
                    </Link>
                  )}
                  {task.status === 'completed' && (
                    <span className="prof-intervention-verified"><CheckCircle2 size={15} /> Confirmada pelo administrador</span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="prof-intervention-footer">
        <GraduationCap size={17} />
        <span>Registe apenas avaliações efectivamente realizadas. A Assistente BI nunca preenche notas automaticamente.</span>
      </div>
    </div>
  );
}

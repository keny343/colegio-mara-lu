import React, { useEffect, useState } from 'react';
import { BookOpen, Plus, Edit2, Trash2, Save, ToggleLeft, ToggleRight, Search, ChevronDown, ChevronUp } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useConfirm } from '../contexts/ConfirmContext';
import { useNotification } from '../contexts/NotificationContext';
import { normalizeSeriesName } from '../utils/serieName';
import { Badge, Button, EmptyState, ErrorState, FormField, Input, LoadingState, Modal, Select, PageHeader } from '../components/ui';
import './AdminPages.css';

const normalizarPesquisa = (valor) => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-AO');

// ===== USUÁRIOS =====
export function AdminUsuarios() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [usuarios, setUsuarios] = useState([]);
  const [buscaUsuarios, setBuscaUsuarios] = useState('');
  // Grupos grandes (ex.: Alunos) começam fechados; a pesquisa abre todos.
  const [gruposAbertos, setGruposAbertos] = useState({});
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [editModal, setEditModal] = useState(null); // user object
  const [form, setForm] = useState({ nome: '', bi: '', email: '', telefone: '', role: 'professor' });
  const [editForm, setEditForm] = useState({ nome: '', email: '', telefone: '', role: 'professor', ativo: true });
  const [coordModal, setCoordModal] = useState(null);
  const [coordForm, setCoordForm] = useState({ tipo: '1_ciclo', curso_id: '', manter_professor: true });
  const [cursos, setCursos] = useState([]);
  const [erro, setErro] = useState('');
  const [erroCarregar, setErroCarregar] = useState(null);
  const [saving, setSaving] = useState(false);

  const carregar = () => {
    const url = isAdmin ? '/admin/usuarios' : '/staff/equipa';
    setLoading(true);
    setErroCarregar(null);
    api.get(url)
      .then(r => setUsuarios(r.data || []))
      .catch(err => setErroCarregar(err))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    carregar();
    api.get('/staff/cursos').then(r => setCursos(r.data)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const abrirNovo = () => {
    setErro('');
    setForm({ nome: '', bi: '', email: '', telefone: '', role: 'professor' });
    setModal(true);
  };

  const abrirEditar = (u) => {
    setErro('');
    setEditModal(u);
    setEditForm({
      nome: u.nome || '',
      email: u.email || '',
      telefone: u.telefone || '',
      role: u.role || 'professor',
      ativo: !!u.ativo,
    });
  };

  const salvar = async (e) => {
    e.preventDefault();
    setErro('');
    setSaving(true);
    try {
      await api.post('/admin/usuarios', {
        ...form,
        bi: (form.bi || '').trim(),
        email: (form.email || '').trim() || undefined,
        nome: (form.nome || '').trim(),
      });
      setModal(false);
      carregar();
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao criar usuário.');
    } finally {
      setSaving(false);
    }
  };

  const salvarEdicao = async (e) => {
    e.preventDefault();
    if (!editModal?.id) return;
    setErro('');
    setSaving(true);
    try {
      await api.put(`/admin/usuarios/${editModal.id}`, {
        nome: (editForm.nome || '').trim(),
        email: (editForm.email || '').trim(),
        telefone: (editForm.telefone || '').trim(),
        role: editForm.role,
        ativo: editForm.ativo,
      });
      setEditModal(null);
      carregar();
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao atualizar usuário.');
    } finally {
      setSaving(false);
    }
  };

  const tipoPadraoCoord = () => {
    if (user?.curso_coordenado) return 'curso';
    if (user?.nivel_coordenado?.includes('2')) return '2_ciclo';
    if (user?.nivel_coordenado) return '1_ciclo';
    return '1_ciclo';
  };

  const abrirCoordenador = (u) => {
    setErro('');
    setCoordModal(u);
    const temCoord = u.curso_coordenado || u.nivel_coordenado;
    const tipoInicial = isAdmin
      ? (u.curso_coordenado ? 'curso' : u.nivel_coordenado?.includes('2') ? '2_ciclo' : temCoord ? '1_ciclo' : '1_ciclo')
      : tipoPadraoCoord();
    const cursoMatch = user?.curso_coordenado
      ? cursos.find(c => c.nome === user.curso_coordenado)
      : null;
    setCoordForm({
      tipo: tipoInicial,
      curso_id: cursoMatch?.id ? String(cursoMatch.id) : '',
      manter_professor: u.role === 'professor',
    });
  };

  const salvarCoordenador = async () => {
    if (!coordModal?.id) return;
    setSaving(true);
    setErro('');
    try {
      const body = { tipo: coordForm.tipo, manter_role_professor: coordForm.manter_professor };
      if (coordForm.tipo === 'curso') {
        if (coordForm.curso_id) body.curso_id = coordForm.curso_id;
        else if (!isAdmin && user?.curso_coordenado) body.curso_nome = user.curso_coordenado;
      }
      const coordUrl = isAdmin
        ? `/admin/usuarios/${coordModal.id}/coordenador`
        : `/staff/usuarios/${coordModal.id}/coordenador`;
      await api.patch(coordUrl, body);
      setCoordModal(null);
      carregar();
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao designar coordenador.');
    } finally {
      setSaving(false);
    }
  };

  const removerCoordenador = async () => {
    if (!coordModal?.id) return;
    setSaving(true);
    try {
      await api.patch(`/admin/usuarios/${coordModal.id}/coordenador`, { tipo: 'remover' });
      // remoção só pelo administrador
      setCoordModal(null);
      carregar();
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao remover coordenação.');
    } finally {
      setSaving(false);
    }
  };

  const toggleAtivo = async (u) => {
    if (!u?.id) return;
    setSaving(true);
    setErro('');
    try {
      await api.put(`/admin/usuarios/${u.id}`, { ativo: !u.ativo });
      carregar();
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao atualizar status.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState />;
  if (erroCarregar) return <ErrorState error={erroCarregar} onRetry={carregar} />;

  const categoriaUsuario = (u) => {
    if (u.role === 'admin') return 'admin';
    if (u.role === 'coordenador' || (u.role === 'professor' && (u.curso_coordenado || u.nivel_coordenado))) return 'coordenador';
    if (u.role === 'professor') return 'professor';
    return 'aluno';
  };

  const gruposUsuarios = [
    { id: 'admin', titulo: 'Administradores' },
    { id: 'coordenador', titulo: 'Coordenadores' },
    { id: 'professor', titulo: 'Professores' },
    { id: 'aluno', titulo: 'Alunos' },
  ].map(grupo => ({
    ...grupo,
    lista: usuarios
      .filter(u => categoriaUsuario(u) === grupo.id)
      .filter(u => !buscaUsuarios.trim() || normalizarPesquisa(u.nome).includes(normalizarPesquisa(buscaUsuarios)))
      .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt', { sensitivity: 'base' })),
  })).filter(grupo => grupo.lista.length > 0);

  const grupoAberto = (grupo) => {
    if (buscaUsuarios.trim()) return true;
    if (gruposAbertos[grupo.id] != null) return gruposAbertos[grupo.id];
    return grupo.lista.length <= 12;
  };

  const roleBadge = (u) => {
    const categoria = categoriaUsuario(u);
    return categoria === 'admin' ? <Badge tone="red">Admin</Badge> :
      categoria === 'coordenador' ? <Badge tone="yellow">Coordenador</Badge> :
      categoria === 'professor' ? <Badge tone="blue">Professor</Badge> :
      <Badge tone="gray">Aluno</Badge>;
  };

  return (
    <div className="page-container">
      <PageHeader
        title={isAdmin ? 'Usuários' : 'Equipa — designar coordenação'}
        subtitle={isAdmin
          ? `${usuarios.length} usuário(s) registrado(s)`
          : 'Designe professores como coordenadores do seu ciclo ou curso (para alterar notas já lançadas).'}
        actions={isAdmin ? <Button variant="primary" icon={<Plus size={18} />} onClick={abrirNovo}>Novo usuário</Button> : null}
      />

      <div className="card filters-card usuarios-filtros-card">
        <FormField label="Pesquisar utilizador" htmlFor="usuarios-busca" className="usuarios-busca-field">
          <div className="usuarios-busca-wrap">
            <Search size={17} aria-hidden="true" />
            <Input
              id="usuarios-busca"
              type="search"
              value={buscaUsuarios}
              onChange={e => setBuscaUsuarios(e.target.value)}
              placeholder="Comece a escrever um nome..."
            />
          </div>
        </FormField>
        <p className="usuarios-resultado">{buscaUsuarios.trim() ? `${gruposUsuarios.reduce((s, g) => s + g.lista.length, 0)} resultado(s)` : `${usuarios.length} utilizador(es)`}</p>
      </div>

      <div className="card ap-tabela-card">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>E-mail</th>
                <th className="col-hide-lg">Telefone</th>
                <th className="col-hide-md">BI</th>
                <th>Tipo</th>
                <th className="col-hide-lg">Cadastro</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {gruposUsuarios.map(grupo => (
                <React.Fragment key={grupo.id}>
                  <tr className="usuarios-grupo-linha">
                    <td colSpan={8}>
                      <button
                        type="button"
                        className="usuarios-grupo-toggle"
                        aria-expanded={grupoAberto(grupo)}
                        onClick={() => setGruposAbertos((g) => ({ ...g, [grupo.id]: !grupoAberto(grupo) }))}
                      >
                        {grupoAberto(grupo) ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                        <span>{grupo.titulo}</span>
                        <span className="usuarios-grupo-contagem">{grupo.lista.length}</span>
                        {!grupoAberto(grupo) && <span className="usuarios-grupo-dica">Mostrar</span>}
                      </button>
                    </td>
                  </tr>
                  {grupoAberto(grupo) && grupo.lista.map(u => (
                    <tr key={u.id}>
                      <td data-label="Nome"><strong>{u.nome}</strong></td>
                      <td data-label="E-mail"><span className="cell-clamp-email">{u.email}</span></td>
                      <td className={`col-hide-lg${u.telefone ? '' : ' td-vazio'}`} data-label="Telefone">{u.telefone || '—'}</td>
                      <td className={`col-hide-md${u.cpf ? '' : ' td-vazio'}`} data-label="BI">{u.cpf || '—'}</td>
                      <td data-label="Tipo">
                        {roleBadge(u)}
                        {(u.curso_coordenado || u.nivel_coordenado) && (
                          <div className="ap-coord-info">{u.nivel_coordenado || u.curso_coordenado}</div>
                        )}
                      </td>
                      <td className="ap-data col-hide-lg" data-label="Cadastro">{u.criado_em ? new Date(u.criado_em).toLocaleDateString('pt-AO') : '—'}</td>
                      <td data-label="Status">
                        <Badge tone={u.ativo ? 'green' : 'red'}>{u.ativo ? 'Ativo' : 'Inativo'}</Badge>
                      </td>
                      <td className="td-actions" data-label="Ações">
                        <div className="ap-acoes">
                          {isAdmin && (
                            <Button variant="ghost" size="sm" iconOnly icon={<Edit2 size={15} />} onClick={() => abrirEditar(u)} aria-label="Editar" title="Editar" />
                          )}
                          {isAdmin && ['professor', 'coordenador'].includes(u.role) && (
                            <Button variant="outline" size="sm" type="button" onClick={() => abrirCoordenador(u)} title="Designar coordenador" aria-label="Designar coordenador">
                              Coordenação
                            </Button>
                          )}
                          {isAdmin && (
                            <Button
                              variant="ghost"
                              size="sm"
                              iconOnly
                              icon={u.ativo ? <ToggleLeft size={16} /> : <ToggleRight size={16} />}
                              onClick={() => toggleAtivo(u)}
                              disabled={saving}
                              aria-label={u.ativo ? 'Desativar' : 'Ativar'}
                              title={u.ativo ? 'Desativar' : 'Ativar'}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              ))}
              {gruposUsuarios.length === 0 && (
                <tr><td colSpan={8} className="usuarios-sem-resultados">Nenhum utilizador corresponde à pesquisa.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modal} onClose={() => setModal(false)} title="Novo usuário" size="md">
        {erro && <div className="alert alert-error">{erro}</div>}
        <form onSubmit={salvar}>
          <FormField label="Nome completo *" htmlFor="us-nome" required>
            <Input id="us-nome" value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} required />
          </FormField>
          <div className="form-row">
            <FormField label="BI *" htmlFor="us-bi" hint="Senha inicial será o próprio BI." required>
              <Input id="us-bi" value={form.bi} onChange={e => setForm({ ...form, bi: e.target.value })} required />
            </FormField>
            <FormField label="Perfil *" htmlFor="us-role" hint="Coordenadores são designados depois, no botão &quot;Coord.&quot;" required>
              <Select id="us-role" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
                <option value="professor">Professor</option>
                <option value="admin">Admin</option>
              </Select>
            </FormField>
          </div>
          <div className="form-row">
            <FormField label="E-mail (opcional)" htmlFor="us-email">
              <Input id="us-email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="Se vazio, será gerado automaticamente" />
            </FormField>
            <FormField label="Telefone" htmlFor="us-telefone">
              <Input id="us-telefone" value={form.telefone} onChange={e => setForm({ ...form, telefone: e.target.value })} placeholder="+244 9xx xxx xxx" />
            </FormField>
          </div>
          <div className="ap-modal-acoes">
            <Button type="button" variant="outline" onClick={() => setModal(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" icon={<Save size={16} />} loading={saving}>
              Criar usuário
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!coordModal} onClose={() => setCoordModal(null)} title={coordModal ? `Designar coordenador — ${coordModal.nome}` : ''} size="md">
        {erro && <div className="alert alert-error">{erro}</div>}
        <p className="ap-coord-desc">
          O coordenador verifica inscrições e altera notas lançadas pelos professores no ciclo ou curso seleccionado.
        </p>
        <FormField label="Âmbito da coordenação *" htmlFor="coord-tipo">
          {isAdmin ? (
            <Select id="coord-tipo" value={coordForm.tipo} onChange={e => setCoordForm({ ...coordForm, tipo: e.target.value })}>
              <option value="1_ciclo">1º ciclo (Pré-escolar até 6ª classe)</option>
              <option value="2_ciclo">2º ciclo (7ª até 9ª classe)</option>
              <option value="curso">Coordenador de curso (10ª classe em diante)</option>
            </Select>
          ) : (
            <p className="ap-coord-fixo">
              {coordForm.tipo === 'curso'
                ? `Curso: ${user?.curso_coordenado || '—'}`
                : coordForm.tipo === '2_ciclo'
                  ? '2º ciclo (7ª–9ª classe)'
                  : '1º ciclo (Pré-escolar–6ª classe)'}
            </p>
          )}
        </FormField>
        {coordForm.tipo === 'curso' && (
          <FormField label="Curso *" htmlFor="coord-curso" hint="Aplica-se às turmas desse curso (10ª–13ª ou 10ª–12ª, conforme o curso).">
            {isAdmin ? (
              <Select id="coord-curso" value={coordForm.curso_id} onChange={e => setCoordForm({ ...coordForm, curso_id: e.target.value })}>
                <option value="">Selecionar curso...</option>
                {cursos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </Select>
            ) : (
              <p className="ap-coord-fixo">{user?.curso_coordenado || '—'}</p>
            )}
          </FormField>
        )}
        {coordModal?.role === 'professor' && (
          <div className="form-group">
            <label className="ap-checkbox-label">
              <input type="checkbox" checked={coordForm.manter_professor} onChange={e => setCoordForm({ ...coordForm, manter_professor: e.target.checked })} />
              Manter também como professor (recomendado se lecciona)
            </label>
          </div>
        )}
        <div className="ap-modal-acoes ap-modal-acoes--wrap">
          <Button variant="outline" onClick={() => setCoordModal(null)}>Cancelar</Button>
          {isAdmin && (coordModal?.curso_coordenado || coordModal?.nivel_coordenado) && (
            <Button variant="danger" onClick={removerCoordenador} disabled={saving}>Remover coordenação</Button>
          )}
          <Button variant="primary" block onClick={salvarCoordenador} disabled={saving || (coordForm.tipo === 'curso' && !coordForm.curso_id)} loading={saving}>
            {saving ? 'A guardar...' : 'Confirmar'}
          </Button>
        </div>
      </Modal>

      <Modal open={!!editModal} onClose={() => setEditModal(null)} title="Editar usuário" size="md">
        {erro && <div className="alert alert-error">{erro}</div>}
        <div className="alert alert-info">
          BI (login): <strong>{editModal?.cpf || '—'}</strong> • Senha inicial: <strong>BI</strong>
        </div>
        <form onSubmit={salvarEdicao}>
          <FormField label="Nome completo" htmlFor="ed-nome">
            <Input id="ed-nome" value={editForm.nome} onChange={e => setEditForm({ ...editForm, nome: e.target.value })} />
          </FormField>
          <div className="form-row">
            <FormField label="E-mail" htmlFor="ed-email">
              <Input id="ed-email" value={editForm.email} onChange={e => setEditForm({ ...editForm, email: e.target.value })} />
            </FormField>
            <FormField label="Telefone" htmlFor="ed-telefone">
              <Input id="ed-telefone" value={editForm.telefone} onChange={e => setEditForm({ ...editForm, telefone: e.target.value })} />
            </FormField>
          </div>
          <div className="form-row">
            <FormField label="Perfil" htmlFor="ed-role" hint={editModal?.role === 'coordenador' ? 'Use "Coord." para alterar a coordenação.' : undefined}>
              <Select id="ed-role" value={editForm.role} onChange={e => setEditForm({ ...editForm, role: e.target.value })} disabled={editModal?.role === 'coordenador'}>
                <option value="aluno">Aluno</option>
                <option value="professor">Professor</option>
                <option value="admin">Admin</option>
              </Select>
            </FormField>
            <FormField label="Status" htmlFor="ed-ativo">
              <Select id="ed-ativo" value={editForm.ativo ? '1' : '0'} onChange={e => setEditForm({ ...editForm, ativo: e.target.value === '1' })}>
                <option value="1">Ativo</option>
                <option value="0">Inativo</option>
              </Select>
            </FormField>
          </div>
          <div className="ap-modal-acoes">
            <Button variant="outline" onClick={() => setEditModal(null)}>Cancelar</Button>
            <Button type="submit" variant="primary" block icon={<Save size={16} />} loading={saving}>
              {saving ? 'Salvando...' : 'Salvar'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ===== SÉRIES =====
const formSerieVazio = { nome: '', nivel: '', vagas_total: 30, ano_letivo: new Date().getFullYear() + 1 };

export function AdminSeries() {
  const [series, setSeries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(formSerieVazio);
  const [erro, setErro] = useState('');
  const [erroCarregar, setErroCarregar] = useState(null);
  const [saving, setSaving] = useState(false);
  const confirm = useConfirm();
  const { error: notifyError } = useNotification();

  const carregar = () => {
    setLoading(true);
    setErroCarregar(null);
    api.get('/series')
      .then(r => setSeries(r.data))
      .catch(err => setErroCarregar(err))
      .finally(() => setLoading(false));
  };
  useEffect(() => { carregar(); }, []);

  const abrirNovo = () => { setEditando(null); setForm(formSerieVazio); setErro(''); setModal(true); };
  const nivelCorrigidoSerie = (s) => {
    const ordemInformada = s?.ordem !== undefined && s?.ordem !== null && s?.ordem !== '' ? Number(s.ordem) : NaN;
    const nomeClasse = String(s?.nome || '').match(/(?:^|\D)(\d{1,2})\s*[ªº]/);
    const classe = Number.isFinite(ordemInformada) && ordemInformada >= 0 && ordemInformada <= 13
      ? ordemInformada
      : nomeClasse ? Number(nomeClasse[1]) : NaN;
    if (classe >= 10 && classe <= 13) return 'II Ciclo (Ensino Secundário 10ª–13ª)';
    if (classe >= 7 && classe <= 9) return 'I Ciclo (Ensino Secundário 7ª–9ª)';
    if (classe >= 0 && classe <= 6) return 'Ensino Primário (pré até 6ª)';
    return s?.nivel || '';
  };

  const abrirEditar = (s) => { setEditando(s.id); setForm({ nome: s.nome, nivel: nivelCorrigidoSerie(s), vagas_total: s.vagas_total, ano_letivo: s.ano_letivo, updated_at: s.updated_at }); setErro(''); setModal(true); };

  const salvar = async e => {
    e.preventDefault();
    if (!form.nome || !form.nivel) return setErro('Nome e nível são obrigatórios.');
    setSaving(true); setErro('');
    try {
      if (editando) await api.put(`/admin/series/${editando}`, form);
      else await api.post('/admin/series', form);
      setModal(false); carregar();
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao salvar.');
      if (err.response?.status === 409) { setModal(false); carregar(); }
    }
    finally { setSaving(false); }
  };

  const excluir = async (id) => {
    const ok = await confirm({
      title: 'Desactivar série',
      message: 'Tem a certeza que deseja desactivar esta série? Novas inscrições deixarão de aceitar esta classe.',
      confirmLabel: 'Desactivar',
      cancelLabel: 'Cancelar',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await api.delete(`/admin/series/${id}`);
      carregar();
    } catch (err) {
      notifyError(err.response?.data?.message || 'Erro ao desactivar série.');
    }
  };

  if (loading) return <LoadingState />;
  if (erroCarregar) return <ErrorState error={erroCarregar} onRetry={carregar} />;

  const NIVEL_ORDEM = [
    'Ensino Primário (pré até 6ª)',
    'I Ciclo (Ensino Secundário 7ª–9ª)',
    'II Ciclo (Ensino Secundário 10ª–13ª)',
  ];
  const niveis = [
    ...NIVEL_ORDEM.filter(n => series.some(s => nivelCorrigidoSerie(s) === n)),
    ...[...new Set(series.map(s => nivelCorrigidoSerie(s)))].filter(n => n && !NIVEL_ORDEM.includes(n)),
  ];

  const ocupacaoPct = (s) => {
    const total = Number(s.vagas_total) || 0;
    if (total <= 0) return 0;
    const ocupadas = Math.max(0, total - Number(s.vagas_disponiveis || 0));
    return Math.min(100, Math.round((ocupadas / total) * 100));
  };

  const toneOcupacao = (pct) => {
    if (pct >= 100) return 'cheia';
    if (pct > 80) return 'alta';
    if (pct > 50) return 'media';
    return 'baixa';
  };

  return (
    <div className="page-container">
      <PageHeader
        title="Classes e Vagas"
        subtitle={`${series.length} classe${series.length === 1 ? '' : 's'} · vagas para inscrição`}
        actions={<Button variant="primary" icon={<Plus size={16} />} onClick={abrirNovo}>Nova classe</Button>}
      />

      {series.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={28} />}
          title="Nenhuma classe configurada"
          message="Crie classes por nível para abrir vagas de inscrição."
          action={<Button variant="primary" icon={<Plus size={16} />} onClick={abrirNovo}>Nova classe</Button>}
        />
      ) : (
        niveis.map(nivel => {
          const lista = series
            .filter(s => nivelCorrigidoSerie(s) === nivel)
            .slice()
            .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt'));
          return (
            <section key={nivel} className="ap-nivel">
              <header className="ap-nivel-head">
                <BookOpen size={15} aria-hidden />
                <h3 className="ap-nivel-titulo">{nivel}</h3>
                <span className="ap-nivel-count">{lista.length}</span>
              </header>
              <div className="card ap-tabela-card">
                <div className="table-container">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Classe</th>
                        <th className="col-num">Ano</th>
                        <th>Ocupação</th>
                        <th className="col-hide-md">Disponíveis</th>
                        <th style={{ width: 88 }}>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lista.map(s => {
                        const total = Number(s.vagas_total) || 0;
                        const disponiveis = Number(s.vagas_disponiveis) || 0;
                        const ocupadas = Math.max(0, total - disponiveis);
                        const pct = ocupacaoPct(s);
                        const tone = toneOcupacao(pct);
                        return (
                          <tr key={s.id}>
                            <td data-label="Classe">
                              <strong>{normalizeSeriesName(s.nome)}</strong>
                            </td>
                            <td className="col-num" data-label="Ano">{s.ano_letivo}</td>
                            <td data-label="Ocupação">
                              <div className="ap-ocup-cell">
                                <div className="ap-ocup-meta">
                                  <span className="ap-ocup-frac">{ocupadas}/{total || '—'}</span>
                                  <span className={`ap-ocup-pct ap-ocup-pct--${tone}`}>{pct}%</span>
                                </div>
                                <div className="ap-ocup-barra" role="presentation">
                                  <div
                                    className={`ap-ocup-fill ap-ocup-fill--${tone}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                            <td className="col-hide-md" data-label="Disponíveis">
                              <span className={`ap-vagas ${disponiveis > 0 ? 'ap-vagas--ok' : 'ap-vagas--zero'}`}>
                                {disponiveis > 0 ? `${disponiveis} vagas` : 'Sem vagas'}
                              </span>
                            </td>
                            <td className="td-actions" data-label="Ações">
                              <div className="ap-acoes">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  iconOnly
                                  icon={<Edit2 size={14} />}
                                  onClick={() => abrirEditar(s)}
                                  aria-label="Editar classe"
                                />
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  iconOnly
                                  icon={<Trash2 size={14} />}
                                  onClick={() => excluir(s.id)}
                                  aria-label="Desactivar classe"
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          );
        })
      )}

      <Modal open={modal} onClose={() => setModal(false)} title={editando ? 'Editar classe' : 'Nova classe'} size="sm">
        <form onSubmit={salvar}>
          {erro && <div className="alert alert-error">{erro}</div>}
          <FormField label="Nome" htmlFor="ser-nome" required>
            <Input id="ser-nome" value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} placeholder="Ex: 1ª classe" required />
          </FormField>
          <FormField label="Nível" htmlFor="ser-nivel" required>
            <Select id="ser-nivel" value={form.nivel} onChange={e => setForm({ ...form, nivel: e.target.value })} required>
              <option value="">Selecionar...</option>
              <option>Ensino Primário (pré até 6ª)</option>
              <option>I Ciclo (Ensino Secundário 7ª–9ª)</option>
              <option>II Ciclo (Ensino Secundário 10ª–13ª)</option>
            </Select>
          </FormField>
          <div className="form-row">
            <FormField label="Total de vagas" htmlFor="ser-vagas">
              <Input id="ser-vagas" type="number" value={form.vagas_total} onChange={e => setForm({ ...form, vagas_total: e.target.value })} min={1} />
            </FormField>
            <FormField label="Ano letivo" htmlFor="ser-ano">
              <Input id="ser-ano" type="number" value={form.ano_letivo} onChange={e => setForm({ ...form, ano_letivo: e.target.value })} />
            </FormField>
          </div>
          <div className="ap-modal-acoes">
            <Button type="button" variant="outline" onClick={() => setModal(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" loading={saving}>
              {editando ? 'Salvar' : 'Criar classe'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

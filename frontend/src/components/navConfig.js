import React from 'react';
import {
  LayoutDashboard, FileText, Users, BookOpen, School, ClipboardList, FileUp, MessageCircle,
  Brain, Bot, FileCheck, AlertTriangle, ClipboardCheck, Home, Calendar, Bell, BarChart3,
} from 'lucide-react';
import { podeEditarNotas } from '../utils/roles';

const I = (C) => <C size={18} aria-hidden="true" />;

/**
 * Navegação única dos três painéis (direcção/coordenação, professor, portal).
 * As permissões são exactamente as que existiam em AdminSidebar, ProfessorSidebar e Navbar;
 * só mudou o agrupamento. Grupos vazios são omitidos.
 */
export function navGroups(variant, user, { notifCount = 0 } = {}) {
  const isAdmin = user?.role === 'admin';
  const isCoordenador = user?.role === 'coordenador';
  const isProfessorCoord = user?.role === 'professor' && !!(user?.curso_coordenado || user?.nivel_coordenado);
  const badge = notifCount > 0 ? notifCount : 0;
  let groups;

  if (variant === 'admin') {
    groups = [
      { label: 'Visão geral', items: [
        { to: '/admin', end: true, label: 'Dashboard', icon: I(LayoutDashboard) },
        { to: '/admin/inscricoes', label: 'Inscrições', icon: I(FileText) },
      ] },
      { label: 'Académico', items: [
        isAdmin && { to: '/admin/series', label: 'Classes / Cursos', icon: I(BookOpen) },
        (isAdmin || isCoordenador || isProfessorCoord) && { to: '/admin/academico', label: 'Académico', icon: I(School) },
        isAdmin && { to: '/admin/ano-lectivo', label: 'Ano lectivo', icon: I(Calendar) },
        (isCoordenador || isProfessorCoord) && { to: '/admin/plano-curricular', label: 'Plano curricular', icon: I(FileUp) },
        podeEditarNotas(user) && { to: '/admin/notas', label: 'Notas', icon: I(ClipboardList) },
      ] },
      { label: 'Pessoas', items: [
        (isAdmin || isCoordenador || isProfessorCoord) && { to: '/admin/usuarios', label: isAdmin ? 'Usuários' : 'Equipa', icon: I(Users) },
      ] },
      { label: 'Inteligência', items: [
        isAdmin && { to: '/admin/analise-dados', label: 'Análise de dados', icon: I(BarChart3) },
        isAdmin && { to: '/admin/assistentes-ia', label: 'Assistentes IA', icon: I(Brain) },
        !isAdmin && { to: '/assistente', label: 'Assistente IA', icon: I(Bot) },
      ] },
      { label: 'Comunicação', items: [
        { to: '/admin/mensagens', label: 'Mensagens', icon: I(MessageCircle), badge },
      ] },
    ];
  } else if (variant === 'professor') {
    groups = [
      { label: 'Visão geral', items: [
        { to: '/professor', end: true, label: 'Dashboard', icon: I(LayoutDashboard) },
        { to: '/professor/intervencoes', label: 'Tarefas de intervenção', icon: I(ClipboardCheck) },
      ] },
      { label: 'Ensino', items: [
        { to: '/professor/notas', label: 'Lançar notas', icon: I(ClipboardList) },
        { to: '/professor/faltas', label: 'Registar Faltas', icon: I(AlertTriangle) },
        { to: '/professor/justificacoes', label: 'Justificações', icon: I(FileCheck) },
        { to: '/professor/materiais', label: 'Materiais', icon: I(FileUp) },
        { to: '/professor/plano-curricular', label: 'Plano curricular', icon: I(BookOpen) },
      ] },
      { label: 'Coordenação', items: [
        isProfessorCoord && { to: '/admin', label: 'Coordenação', icon: I(LayoutDashboard) },
        isProfessorCoord && podeEditarNotas(user) && { to: '/admin/notas', label: 'Notas (coord.)', icon: I(BookOpen) },
      ] },
      { label: 'Inteligência', items: [
        { to: '/assistente', label: 'Assistente Geral', icon: I(Brain) },
      ] },
      { label: 'Comunicação', items: [
        { to: '/professor/mensagens', label: 'Mensagens', icon: I(MessageCircle), badge },
      ] },
    ];
  } else if (user?.role === 'aluno') {
    groups = [
      { label: 'Visão geral', items: [
        { to: '/portal', end: true, label: 'Início', icon: I(Home) },
      ] },
      { label: 'A minha escola', items: [
        { to: '/portal/faltas', label: 'Faltas', icon: I(AlertTriangle) },
        { to: '/portal/calendario', label: 'Calendário', icon: I(Calendar) },
        { to: '/portal/materiais', label: 'Materiais', icon: I(BookOpen) },
        { to: '/portal/plano-curricular', label: 'Plano curricular', icon: I(FileUp) },
        { to: '/portal/documentos', label: 'Documentos', icon: I(FileText) },
      ] },
      { label: 'Inteligência', items: [
        { to: '/assistente', label: 'Assistente IA', icon: I(Bot) },
      ] },
      { label: 'Comunicação', items: [
        { to: '/portal/mensagens', label: 'Mensagens', icon: I(MessageCircle), badge },
      ] },
    ];
  } else {
    // encarregado de educação
    groups = [
      { label: 'Visão geral', items: [
        { to: '/portal', end: true, label: 'Meu Portal', icon: I(Home) },
      ] },
      { label: 'Educandos', items: [
        { to: '/portal/alunos', label: 'Meus Alunos', icon: I(Users) },
        { to: '/portal/inscricoes', label: 'Inscrições', icon: I(ClipboardList) },
      ] },
      { label: 'Comunicação', items: [
        { to: '/portal/notificacoes', label: 'Notificações', icon: I(Bell), badge },
      ] },
    ];
  }

  return groups
    .map((g) => ({ ...g, items: g.items.filter(Boolean) }))
    .filter((g) => g.items.length > 0);
}

export function shellInfo(variant, user) {
  if (variant === 'admin') {
    return {
      subtitle: user?.role === 'admin' ? 'Painel administrativo' : 'Painel de coordenação',
      perfilPath: '/admin/perfil',
      navLabel: 'Navegação administrativa',
    };
  }
  if (variant === 'professor') {
    return { subtitle: 'Painel do professor', perfilPath: '/professor/perfil', navLabel: 'Navegação do professor' };
  }
  return {
    subtitle: user?.role === 'aluno' ? 'Portal do aluno' : 'Portal do encarregado',
    perfilPath: '/portal/perfil',
    navLabel: 'Navegação do portal',
  };
}

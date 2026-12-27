import React, { useState } from 'react';
import { Lock, Unlock, CalendarClock } from 'lucide-react';
import api from '../services/api';
import { Button, Badge, ConfirmDialog } from './ui';

const fmtData = (v) => (v ? new Date(v.length <= 10 ? `${v}T00:00:00` : v).toLocaleDateString('pt-PT') : '—');

/**
 * Estado da pauta do trimestre escolhido e da pauta final de uma turma, com os botões de
 * fecho (administrador e coordenador) e reabertura (só administrador, com motivo).
 * O estado é carregado pela página (prop `estado`) para também bloquear as células.
 */
export default function PautaFechoPainel({ estado, turmaId, trimestre, pedirMotivo, onAlterado, onErro, onSucesso }) {
  const [confirmar, setConfirmar] = useState(null); // linha a fechar
  const [aEnviar, setAEnviar] = useState(false);
  if (!estado || !Array.isArray(estado.trimestres)) return null;

  const linhas = estado.trimestres.filter((t) => t.trimestre === Number(trimestre) || t.trimestre === 4);
  const finalFechada = !!estado.trimestres.find((t) => t.trimestre === 4 && t.fechada);
  const anterioresFechados = [1, 2, 3].every((n) => estado.trimestres.find((t) => t.trimestre === n)?.fechada);

  const enviar = async (linha, accao, motivo) => {
    setAEnviar(true);
    try {
      const r = await api.post(`/staff/turmas/${turmaId}/pauta-fecho`, { trimestre: linha.trimestre, accao, motivo });
      onSucesso?.(r.data?.message || 'Feito.');
      await onAlterado?.();
    } catch (e) {
      onErro?.(e.response?.data?.message || 'Não foi possível alterar o estado da pauta.');
    } finally {
      setAEnviar(false);
      setConfirmar(null);
    }
  };

  const reabrir = async (linha) => {
    const motivo = await pedirMotivo({
      titulo: `Reabrir ${linha.trimestre === 4 ? 'a pauta final' : `a pauta do ${linha.nome}`}`,
      mensagem: 'As notas voltam a poder ser lançadas e alteradas. A reabertura fica registada.',
      confirmar: 'Reabrir',
    });
    if (motivo) await enviar(linha, 'reabrir', motivo);
  };

  return (
    <div className="pauta-fecho" aria-live="polite">
      {linhas.map((l) => {
        const nome = l.trimestre === 4 ? 'Pauta final' : `Pauta do ${l.nome}`;
        const podeFechar = estado.pode_fechar && !l.fechada && (l.trimestre !== 4 || anterioresFechados);
        const podeReabrir = estado.pode_reabrir && l.fechada && (l.trimestre === 4 || !finalFechada);
        return (
          <div key={l.trimestre} className={`pauta-fecho-linha${l.fechada ? ' is-fechada' : ''}`}>
            <div className="pauta-fecho-info">
              <strong>{nome}</strong>{' '}
              {l.fechada ? <Badge tone="danger">Fechada</Badge> : <Badge tone="success">Aberta</Badge>}
              <div className="pauta-fecho-detalhe">
                {l.fechada
                  ? `Fechada em ${fmtData(l.ultimo_em)}${l.ultimo_por ? ` por ${l.ultimo_por}` : ''}. As notas estão bloqueadas.`
                  : l.notas_em_falta > 0
                    ? `${l.notas_em_falta} nota(s) por lançar${l.trimestre === 4 ? ' no ano' : ''}.`
                    : 'Todas as notas lançadas.'}
                {l.trimestre !== 4 && l.prazo_notas && (
                  <span className={`pauta-fecho-prazo${l.prazo_terminado && !l.fechada ? ' is-terminado' : ''}`}>
                    <CalendarClock size={13} aria-hidden="true" /> Prazo de lançamento: {fmtData(l.prazo_notas)}
                    {l.prazo_terminado && !l.fechada ? ' (terminou)' : ''}
                  </span>
                )}
                {l.reaberturas > 0 && <span className="pauta-fecho-reab">Reaberta {l.reaberturas} vez(es).</span>}
              </div>
            </div>
            <div className="pauta-fecho-acoes">
              {podeFechar && (
                <Button variant="outline" size="sm" icon={<Lock size={14} />} disabled={aEnviar} onClick={() => setConfirmar(l)}>
                  Fechar
                </Button>
              )}
              {podeReabrir && (
                <Button variant="outline" size="sm" icon={<Unlock size={14} />} disabled={aEnviar} onClick={() => reabrir(l)}>
                  Reabrir
                </Button>
              )}
            </div>
          </div>
        );
      })}
      <ConfirmDialog
        open={!!confirmar}
        title={confirmar ? `Fechar ${confirmar.trimestre === 4 ? 'a pauta final' : `a pauta do ${confirmar.nome}`}?` : ''}
        message={confirmar
          ? `Depois de fechada, ninguém pode lançar nem alterar notas ${confirmar.trimestre === 4 ? 'desta turma (incluindo recurso, exame e 2.ª chamada)' : 'deste trimestre'}. Só o administrador a pode reabrir, com motivo.${confirmar.notas_em_falta > 0 ? ` Atenção: faltam ${confirmar.notas_em_falta} nota(s).` : ''}`
          : ''}
        variant="primary"
        confirmLabel="Fechar pauta"
        loading={aEnviar}
        onConfirm={() => enviar(confirmar, 'fechar')}
        onCancel={() => setConfirmar(null)}
      />
    </div>
  );
}

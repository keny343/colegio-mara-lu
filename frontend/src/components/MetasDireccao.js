import React, { useEffect, useState } from 'react';
import api from '../services/api';
import { getErrorMessage } from '../services/errors';
import { Modal, Button } from './ui';

/** Metas da direcção para os semáforos do painel (valor e margem de tolerância). */
export default function MetasDireccao({ onClose, onSaved }) {
  const [metas, setMetas] = useState(null);
  const [erro, setErro] = useState('');
  const [aGuardar, setAGuardar] = useState(false);

  useEffect(() => {
    let vivo = true;
    api.get('/assistants/bi/metas')
      .then((res) => { if (vivo) setMetas(res.data.data); })
      .catch((err) => { if (vivo) setErro(getErrorMessage(err, 'Não foi possível carregar as metas.')); });
    return () => { vivo = false; };
  }, []);

  const mudar = (chave, campo) => (e) => setMetas((m) => ({ ...m, [chave]: { ...m[chave], [campo]: e.target.value } }));

  const guardar = async () => {
    setAGuardar(true);
    setErro('');
    try {
      const corpo = Object.fromEntries(Object.entries(metas).map(([k, v]) => [k, { valor: Number(v.valor), margem: Number(v.margem) }]));
      await api.put('/assistants/bi/metas', { metas: corpo });
      onSaved?.();
      onClose();
    } catch (err) {
      setErro(getErrorMessage(err, 'Não foi possível guardar as metas.'));
    } finally {
      setAGuardar(false);
    }
  };

  return (
    <Modal
      open
      size="sm"
      title="Metas do painel"
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={guardar} disabled={!metas || aGuardar}>{aGuardar ? 'A guardar…' : 'Guardar metas'}</Button>
        </>
      )}
    >
      <p className="metas-ajuda">
        Verde: dentro da meta. Amarelo: fora da meta, mas dentro da margem. Vermelho: fora da margem.
      </p>
      {erro && <div className="alert alert-error" role="alert">{erro}</div>}
      {!metas && !erro && <p>A carregar…</p>}
      {metas && (
        <div className="metas-lista">
          {Object.entries(metas).map(([chave, m]) => (
            <fieldset key={chave}>
              <legend>{m.label} <small>({m.tipo === 'max' ? 'no máximo' : 'pelo menos'})</small></legend>
              <label>
                Meta
                <input type="number" min="0" max="100" step="0.5" value={m.valor} onChange={mudar(chave, 'valor')} aria-label={`Meta: ${m.label}`} />
              </label>
              <label>
                Margem
                <input type="number" min="0" max="100" step="0.5" value={m.margem} onChange={mudar(chave, 'margem')} aria-label={`Margem: ${m.label}`} />
              </label>
            </fieldset>
          ))}
        </div>
      )}
    </Modal>
  );
}

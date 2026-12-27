import React, { useCallback, useRef, useState } from 'react';
import { Modal, Button, FormField, Textarea } from './ui';

const MINIMO = 5;

/**
 * Janela que pede um motivo (alteração de nota, reabertura de pauta).
 * Uso:
 *   const [motivoModal, pedirMotivo] = useMotivo();
 *   const motivo = await pedirMotivo({ titulo, mensagem }); // null se cancelar
 *   ... {motivoModal}
 */
export function useMotivo() {
  const [pedido, setPedido] = useState(null);
  const [texto, setTexto] = useState('');
  const [tocado, setTocado] = useState(false);
  const resolver = useRef(null);

  const pedirMotivo = useCallback((opcoes = {}) => new Promise((resolve) => {
    resolver.current = resolve;
    setTexto('');
    setTocado(false);
    setPedido(opcoes);
  }), []);

  const fechar = (valor) => {
    const r = resolver.current;
    resolver.current = null;
    setPedido(null);
    if (r) r(valor);
  };

  const valido = texto.trim().length >= MINIMO;
  const confirmar = (e) => {
    if (e) e.preventDefault();
    setTocado(true);
    if (valido) fechar(texto.trim());
  };

  const elemento = (
    <Modal
      open={!!pedido}
      onClose={() => fechar(null)}
      title={pedido?.titulo || 'Indique o motivo'}
      size="sm"
      footer={(
        <>
          <Button variant="outline" onClick={() => fechar(null)}>Cancelar</Button>
          <Button variant="primary" onClick={confirmar}>{pedido?.confirmar || 'Confirmar'}</Button>
        </>
      )}
    >
      <form onSubmit={confirmar}>
        {pedido?.mensagem && <p className="confirm-message">{pedido.mensagem}</p>}
        <FormField
          label="Motivo *"
          htmlFor="motivo-texto"
          hint="Fica registado no histórico, com o seu nome e a data."
          error={tocado && !valido ? `Escreva pelo menos ${MINIMO} caracteres.` : undefined}
        >
          <Textarea
            id="motivo-texto"
            rows={3}
            maxLength={500}
            value={texto}
            invalid={tocado && !valido}
            onChange={(e) => setTexto(e.target.value)}
            autoFocus
          />
        </FormField>
      </form>
    </Modal>
  );

  return [elemento, pedirMotivo];
}

/**
 * Envia um pedido; se o servidor responder MOTIVO_OBRIGATORIO, pede o motivo e repete.
 * Lança { cancelado: true } se a pessoa cancelar.
 */
export async function enviarComMotivo(api, url, corpo, pedirMotivo, titulo = 'Alterar nota já lançada') {
  try {
    return await api.post(url, corpo);
  } catch (e) {
    if (e.response?.data?.code !== 'MOTIVO_OBRIGATORIO') throw e;
    const motivo = await pedirMotivo({ titulo, mensagem: e.response.data.message, confirmar: 'Guardar alteração' });
    if (!motivo) {
      const cancelado = new Error('cancelado');
      cancelado.cancelado = true;
      throw cancelado;
    }
    return api.post(url, { ...corpo, motivo });
  }
}

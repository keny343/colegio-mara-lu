import React, { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import useIdleLogout, { clearActivity, IDLE_MINUTES } from '../hooks/useIdleLogout';
import { Modal, Button } from './ui';

/** Termina a sessão depois de IDLE_MINUTES sem actividade (aviso no último minuto). */
export default function IdleLogout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const onTimeout = useCallback(async () => {
    clearActivity();
    await logout();
    navigate('/login', { replace: true, state: { motivo: 'inactividade' } });
  }, [logout, navigate]);

  const { secondsLeft, keepAlive } = useIdleLogout({ active: Boolean(user), onTimeout });

  if (!user || secondsLeft === null) return null;
  return (
    <Modal
      open
      size="sm"
      title="A sessão vai terminar"
      onClose={keepAlive}
      footer={(
        <>
          <Button variant="secondary" onClick={onTimeout}>Sair agora</Button>
          <Button onClick={keepAlive}>Continuar</Button>
        </>
      )}
    >
      <p>
        Não houve actividade nos últimos {IDLE_MINUTES - 1} minutos. Por segurança, a sessão
        termina dentro de <strong>{secondsLeft} s</strong>.
      </p>
    </Modal>
  );
}

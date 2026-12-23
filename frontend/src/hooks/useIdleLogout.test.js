import React from 'react';
import { render, screen, act } from '@testing-library/react';
import useIdleLogout, { IDLE_STORAGE_KEY, markActivity } from './useIdleLogout';

function Harness({ onTimeout, minutes = 2 }) {
  const { secondsLeft, keepAlive } = useIdleLogout({ active: true, onTimeout, minutes, warningSeconds: 60 });
  return (
    <div>
      <span data-testid="left">{secondsLeft === null ? 'sem aviso' : secondsLeft}</span>
      <button type="button" onClick={keepAlive}>Continuar</button>
    </div>
  );
}

describe('fim de sessão por inactividade', () => {
  beforeEach(() => { jest.useFakeTimers(); window.localStorage.clear(); });
  afterEach(() => { jest.useRealTimers(); });

  test('avisa no último minuto e termina no fim do tempo', () => {
    const onTimeout = jest.fn();
    render(<Harness onTimeout={onTimeout} />);
    act(() => { jest.advanceTimersByTime(59 * 1000); });
    expect(screen.getByTestId('left').textContent).toBe('sem aviso');
    act(() => { jest.advanceTimersByTime(2 * 1000); });
    expect(Number(screen.getByTestId('left').textContent)).toBeLessThanOrEqual(60);
    act(() => { jest.advanceTimersByTime(60 * 1000); });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  test('actividade (teclado, rato) reinicia a contagem', () => {
    const onTimeout = jest.fn();
    render(<Harness onTimeout={onTimeout} />);
    act(() => { jest.advanceTimersByTime(50 * 1000); });
    act(() => { window.dispatchEvent(new Event('keydown')); });
    act(() => { jest.advanceTimersByTime(100 * 1000); });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  test('«Continuar» fecha o aviso', () => {
    const onTimeout = jest.fn();
    render(<Harness onTimeout={onTimeout} />);
    act(() => { jest.advanceTimersByTime(70 * 1000); });
    act(() => { screen.getByText('Continuar').click(); });
    expect(screen.getByTestId('left').textContent).toBe('sem aviso');
    act(() => { jest.advanceTimersByTime(30 * 1000); });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  test('ao reabrir depois do limite, termina logo', () => {
    markActivity(Date.now() - 3 * 60 * 1000);
    const onTimeout = jest.fn();
    render(<Harness onTimeout={onTimeout} />);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  test('actividade noutro separador mantém este aberto', () => {
    const onTimeout = jest.fn();
    render(<Harness onTimeout={onTimeout} />);
    act(() => { jest.advanceTimersByTime(90 * 1000); });
    act(() => { window.localStorage.setItem(IDLE_STORAGE_KEY, String(Date.now())); });
    act(() => { jest.advanceTimersByTime(2 * 1000); });
    expect(screen.getByTestId('left').textContent).toBe('sem aviso');
    expect(onTimeout).not.toHaveBeenCalled();
  });
});

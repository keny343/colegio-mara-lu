import React from 'react';
import { render, screen, act } from '@testing-library/react';
import ServerWarmingBanner from './ServerWarmingBanner';

test('mostra o aviso enquanto o servidor arranca e esconde-o quando fica pronto', () => {
  render(<ServerWarmingBanner />);
  expect(screen.queryByRole('status')).toBeNull();
  act(() => { window.dispatchEvent(new CustomEvent('server:warming', { detail: { since: Date.now(), attempt: 1 } })); });
  expect(screen.getByRole('status').textContent).toMatch(/O servidor está a iniciar/);
  act(() => { window.dispatchEvent(new CustomEvent('server:ready')); });
  expect(screen.queryByRole('status')).toBeNull();
});

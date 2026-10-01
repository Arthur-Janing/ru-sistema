// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationCenter } from './NotificationCenter';
import type { AppNotification } from '../types';

// RF15 — sino com contador de não lidos e painel de avisos.

const pushState = vi.fn();

vi.mock('../lib/push', () => ({
  getPushState: () => pushState(),
  isIosBrowserTab: () => false,
  subscribeToPush: vi.fn(),
  unsubscribeFromPush: vi.fn(),
}));

const avisos: AppNotification[] = [
  {
    id: 'a',
    title: 'RU fechado',
    body: 'Feriado de 12/10.',
    priority: 'importante',
    action: null,
    createdAt: '2026-10-01T15:00:00Z',
    expiresAt: null,
  },
  {
    id: 'b',
    title: 'Cardápio da semana',
    body: 'Já publicado.',
    priority: 'normal',
    action: 'cardapio',
    createdAt: '2026-09-30T12:00:00Z',
    expiresAt: null,
  },
];

describe('NotificationCenter', () => {
  afterEach(cleanup);

  it('mostra o número de não lidos e, ao abrir, marca como lidos', async () => {
    pushState.mockResolvedValue('unavailable');
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(
      <NotificationCenter
        notifications={avisos}
        unreadIds={['a']}
        onOpen={onOpen}
        onNavigate={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Avisos: 1 não lido' }));

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByText('RU fechado')).toBeTruthy();
    expect(screen.getByText('Importante')).toBeTruthy();
    // push não configurado no servidor: nenhum botão de ativar
    expect(screen.queryByRole('button', { name: /receber avisos/i })).toBeNull();
  });

  it('o atalho do aviso leva à aba e fecha o painel', async () => {
    pushState.mockResolvedValue('unavailable');
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    render(
      <NotificationCenter
        notifications={avisos}
        unreadIds={[]}
        onOpen={vi.fn()}
        onNavigate={onNavigate}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Avisos' }));
    await user.click(screen.getByRole('button', { name: 'Ver cardápio' }));

    expect(onNavigate).toHaveBeenCalledWith('cardapio');
    expect(screen.queryByText('Cardápio da semana')).toBeNull();
  });

  it('com push disponível oferece ativar neste aparelho', async () => {
    pushState.mockResolvedValue('unsubscribed');
    const user = userEvent.setup();
    render(
      <NotificationCenter notifications={[]} unreadIds={[]} onOpen={vi.fn()} onNavigate={vi.fn()} />
    );

    await user.click(screen.getByRole('button', { name: 'Avisos' }));

    expect(screen.getByText('Nenhum aviso no momento.')).toBeTruthy();
    expect(
      await screen.findByRole('button', { name: /receber avisos neste aparelho/i })
    ).toBeTruthy();
  });

  it('Esc fecha o painel', async () => {
    pushState.mockResolvedValue('unavailable');
    const user = userEvent.setup();
    render(
      <NotificationCenter
        notifications={avisos}
        unreadIds={[]}
        onOpen={vi.fn()}
        onNavigate={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Avisos' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByText('RU fechado')).toBeNull();
  });
});

// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushPrompt } from './PushPrompt';

// RF15 — convite para ativar os avisos na primeira abertura do app instalado.

const standalone = vi.fn();
const pushState = vi.fn();
const subscribe = vi.fn();

vi.mock('../lib/install', () => ({ isStandalone: () => standalone() }));
vi.mock('../lib/push', () => ({
  isPushSupported: () => true,
  getPushState: () => pushState(),
  subscribeToPush: () => subscribe(),
}));

function setPermission(permission: NotificationPermission) {
  vi.stubGlobal('Notification', { permission });
}

beforeEach(() => {
  localStorage.clear();
  standalone.mockReturnValue(true);
  pushState.mockResolvedValue('unsubscribed');
  subscribe.mockResolvedValue('subscribed');
  setPermission('default');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const title = /receber os avisos do ru/i;

describe('PushPrompt', () => {
  it('aparece na primeira abertura do app instalado', async () => {
    render(<PushPrompt />);
    expect(await screen.findByRole('dialog', { name: title })).toBeTruthy();
  });

  it('"Ativar avisos" pede a permissão e não volta mais', async () => {
    render(<PushPrompt />);
    await userEvent.click(await screen.findByRole('button', { name: /ativar avisos/i }));

    expect(subscribe).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    cleanup();
    render(<PushPrompt />);
    await Promise.resolve();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('"Agora não" fecha sem pedir permissão e não volta mais', async () => {
    render(<PushPrompt />);
    await userEvent.click(await screen.findByRole('button', { name: /agora não/i }));

    expect(subscribe).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem('ru_sistema_push_prompted')).not.toBeNull();
  });

  it('falha ao gravar a inscrição mantém o convite aberto com o erro', async () => {
    subscribe.mockRejectedValue(new Error('rede'));
    render(<PushPrompt />);
    await userEvent.click(await screen.findByRole('button', { name: /ativar avisos/i }));

    expect(await screen.findByText(/não foi possível ativar/i)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it.each([
    ['no navegador (app não instalado)', () => standalone.mockReturnValue(false)],
    ['com a permissão já concedida', () => setPermission('granted')],
    ['com a permissão bloqueada', () => setPermission('denied')],
    ['sem push no servidor', () => pushState.mockResolvedValue('unavailable')],
    ['já inscrito', () => pushState.mockResolvedValue('subscribed')],
  ])('não aparece %s', async (_, arrange) => {
    arrange();
    render(<PushPrompt />);
    // deixa a promessa de getPushState resolver antes de conferir
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

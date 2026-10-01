// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNotifications } from './useNotifications';

// RF15 — central de avisos: o que foi lido fica só neste aparelho.

const STORAGE_KEY = 'ru_sistema_read_notifications';
const get = vi.fn();

vi.mock('../lib/api', () => ({ api: { get: (...args: unknown[]) => get(...args) } }));

function notification(id: string) {
  return {
    id,
    title: `Aviso ${id}`,
    body: 'Mensagem',
    priority: 'normal',
    action: null,
    createdAt: '2026-10-01T15:00:00Z',
    expiresAt: null,
  };
}

describe('useNotifications', () => {
  beforeEach(() => {
    get.mockReset();
    localStorage.clear();
  });
  afterEach(cleanup);

  it('primeira visita: avisos em vigor aparecem como não lidos', async () => {
    get.mockResolvedValue([notification('a'), notification('b')]);

    const { result } = renderHook(() => useNotifications());

    await waitFor(() => expect(result.current.unreadCount).toBe(2));
    expect(get).toHaveBeenCalledWith('/notifications', { auth: false });
  });

  it('marcar como lido grava neste aparelho e guarda só os ids em vigor', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(['antigo-ja-removido', 'a']));
    get.mockResolvedValue([notification('a'), notification('b')]);

    const { result } = renderHook(() => useNotifications());
    await waitFor(() => expect(result.current.unreadIds).toEqual(['b']));

    act(() => result.current.markAllRead());

    expect(result.current.unreadCount).toBe(0);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(['a', 'b']);
  });

  it('sem avisos carregados (ex.: sem rede), marcar como lido não apaga o histórico', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(['a']));
    get.mockRejectedValue(new Error('offline'));

    const { result } = renderHook(() => useNotifications());
    await waitFor(() => expect(get).toHaveBeenCalled());

    act(() => result.current.markAllRead());

    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(['a']);
  });

  it('localStorage corrompido não quebra a tela', async () => {
    localStorage.setItem(STORAGE_KEY, '{não é json');
    get.mockResolvedValue([notification('a')]);

    const { result } = renderHook(() => useNotifications());

    await waitFor(() => expect(result.current.unreadCount).toBe(1));
  });
});

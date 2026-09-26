// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMenuNotifications } from './useMenuNotifications';

// RF15 — notificação in-app: compara a última atualização do cardápio
// (GET /menu/latest) com a última que este navegador já viu (localStorage).

const STORAGE_KEY = 'ru_sistema_last_seen_menu_update';
const get = vi.fn();

vi.mock('../lib/api', () => ({ api: { get: (...args: unknown[]) => get(...args) } }));

describe('useMenuNotifications', () => {
  beforeEach(() => {
    get.mockReset();
    localStorage.clear();
  });
  afterEach(cleanup);

  it('primeira visita: grava a referência e NÃO notifica', async () => {
    get.mockResolvedValue({ updatedAt: '2026-09-10T10:00:00Z' });

    const { result } = renderHook(() => useMenuNotifications());

    await waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toBe('2026-09-10T10:00:00Z'));
    expect(result.current.hasNewMenu).toBe(false);
  });

  it('cardápio mais novo que o último visto notifica; dispensar guarda o novo valor', async () => {
    localStorage.setItem(STORAGE_KEY, '2026-09-10T10:00:00Z');
    get.mockResolvedValue({ updatedAt: '2026-09-11T08:30:00Z' });

    const { result } = renderHook(() => useMenuNotifications());

    await waitFor(() => expect(result.current.hasNewMenu).toBe(true));

    act(() => result.current.dismiss());

    expect(result.current.hasNewMenu).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('2026-09-11T08:30:00Z');
  });

  it('mesma versão já vista não notifica', async () => {
    localStorage.setItem(STORAGE_KEY, '2026-09-10T10:00:00Z');
    get.mockResolvedValue({ updatedAt: '2026-09-10T10:00:00Z' });

    const { result } = renderHook(() => useMenuNotifications());

    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(result.current.hasNewMenu).toBe(false);
  });

  it('ainda não há cardápio publicado (updatedAt null): não notifica nem grava nada', async () => {
    get.mockResolvedValue({ updatedAt: null });

    const { result } = renderHook(() => useMenuNotifications());

    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(result.current.hasNewMenu).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('falha de rede no polling não quebra nem notifica', async () => {
    localStorage.setItem(STORAGE_KEY, '2026-09-10T10:00:00Z');
    get.mockRejectedValue(new TypeError('Failed to fetch'));

    const { result } = renderHook(() => useMenuNotifications());

    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(result.current.hasNewMenu).toBe(false);
  });

  it('consulta GET /menu/latest sem enviar o token do usuário (rota pública)', async () => {
    get.mockResolvedValue({ updatedAt: null });

    renderHook(() => useMenuNotifications());

    await waitFor(() => expect(get).toHaveBeenCalledWith('/menu/latest', { auth: false }));
  });
});

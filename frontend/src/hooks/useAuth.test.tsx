// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  getAccessToken,
  getRefreshToken,
  SESSION_EXPIRED_EVENT,
  SESSION_EXPIRED_MESSAGE,
  setAccessToken,
  setRefreshToken,
} from '../lib/api';
import { IDLE_LOGOUT_MESSAGE, markActivity } from '../lib/idle';
import { AuthProvider, useAuth } from './useAuth';

// RF12 — sessão ao carregar o app. O token só pode ser descartado quando o
// backend diz que ele não vale (401/403); instabilidade do Supabase (503) ou
// da rede não pode deslogar ninguém.

const get = vi.fn();

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args), post: vi.fn() },
}));

const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;

const profile = { id: 'user-1', name: 'Fulano', role: 'admin' as const };

describe('AuthProvider — sessão ao carregar', () => {
  beforeEach(() => {
    get.mockReset();
    localStorage.clear();
  });
  afterEach(cleanup);

  it('sem token guardado não chama a API e termina de carregar deslogado', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('token válido carrega o perfil', async () => {
    setAccessToken('token-bom');
    get.mockResolvedValue(profile);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.user).toEqual(profile));
    expect(get).toHaveBeenCalledWith('/auth/me');
    expect(getAccessToken()).toBe('token-bom');
  });

  it.each([
    ['expirado/inválido (401)', 401],
    ['sem perfil (403)', 403],
  ])('token %s é descartado', async (_label, status) => {
    setAccessToken('token-ruim');
    get.mockRejectedValue(new ApiError('Token inválido ou expirado', status));

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(getAccessToken()).toBeNull();
  });

  it('503 (Supabase fora do ar) NÃO apaga o token', async () => {
    setAccessToken('token-bom');
    get.mockRejectedValue(new ApiError('Serviço de autenticação indisponível no momento.', 503));

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(getAccessToken()).toBe('token-bom');
  });

  it('falha de rede NÃO apaga o token', async () => {
    setAccessToken('token-bom');
    get.mockRejectedValue(new TypeError('Failed to fetch'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(getAccessToken()).toBe('token-bom');
  });

  it('token 401 descarta também o refresh_token guardado', async () => {
    setAccessToken('token-ruim');
    setRefreshToken('refresh-ruim');
    get.mockRejectedValue(new ApiError('Token inválido ou expirado', 401));

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(getRefreshToken()).toBeNull();
  });

  it('quando o cliente HTTP avisa que a sessão expirou, desloga com mensagem', async () => {
    setAccessToken('token-bom');
    get.mockResolvedValue(profile);

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.user).toEqual(profile));

    act(() => {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    });

    await waitFor(() => expect(result.current.user).toBeNull());
    expect(result.current.error).toBe(SESSION_EXPIRED_MESSAGE);
  });

  it('logout limpa os tokens na hora e encerra a sessão no servidor', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('token-bom');
    setRefreshToken('refresh-bom');
    get.mockResolvedValue(profile);

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.user).toEqual(profile));

    act(() => result.current.logout());

    expect(result.current.user).toBeNull();
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
    // antes o refresh_token continuava valendo no servidor para sempre
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/logout$/),
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer token-bom' },
      })
    );
    vi.unstubAllGlobals();
  });
});

// RF12 — sessão do painel encerrada depois de 8 horas sem uso
describe('AuthProvider — inatividade', () => {
  const HOUR = 60 * 60 * 1000;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    get.mockReset();
    localStorage.clear();
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('voltar depois de mais de 8 h sem uso encerra a sessão sem abrir o painel', async () => {
    setAccessToken('token-bom');
    setRefreshToken('refresh-bom');
    markActivity(Date.now() - 9 * HOUR);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(result.current.error).toBe(IDLE_LOGOUT_MESSAGE);
    expect(get).not.toHaveBeenCalled();
    expect(getAccessToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/logout$/),
      expect.anything()
    );
  });

  // a conferência roda a cada minuto e quando a aba volta a aparecer; aqui
  // dispara pelo retorno da aba (setInterval falso travaria o waitFor)
  const tabBack = () => document.dispatchEvent(new Event('visibilitychange'));

  it('com o painel aberto e parado, encerra quando passa de 8 h', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-16T08:00:00Z'));
    setAccessToken('token-bom');
    get.mockResolvedValue(profile);

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.user).toEqual(profile));

    // 7 h depois ainda vale
    vi.setSystemTime(new Date('2026-10-16T15:00:00Z'));
    act(tabBack);
    expect(result.current.user).toEqual(profile);

    vi.setSystemTime(new Date('2026-10-16T16:30:00Z'));
    act(tabBack);
    expect(result.current.user).toBeNull();
    expect(result.current.error).toBe(IDLE_LOGOUT_MESSAGE);
    expect(getAccessToken()).toBeNull();
  });

  it('uso do painel (clique) adia o encerramento', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-16T08:00:00Z'));
    setAccessToken('token-bom');
    get.mockResolvedValue(profile);

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.user).toEqual(profile));

    vi.setSystemTime(new Date('2026-10-16T15:00:00Z'));
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
    });
    vi.setSystemTime(new Date('2026-10-16T22:00:00Z'));
    act(tabBack);

    expect(result.current.user).toEqual(profile);
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  api,
  ApiError,
  downloadAuthenticated,
  getAccessToken,
  getRefreshToken,
  SESSION_EXPIRED_EVENT,
  setAccessToken,
  setRefreshToken,
} from './api';

// RF12 — o access_token do Supabase vence em 1 hora. O cliente HTTP renova a
// sessão sozinho num 401 (uma renovação por vez) e repete a requisição; só
// quando o refresh_token também não vale é que a sessão termina.

const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('api — renovação da sessão', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('num 401 com refresh_token guardado, renova e repete a requisição com o token novo', async () => {
    setAccessToken('token-velho');
    setRefreshToken('refresh-velho');
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Token inválido ou expirado' }))
      .mockResolvedValueOnce(
        jsonResponse(200, { access_token: 'token-novo', refresh_token: 'refresh-novo' })
      )
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' }));

    await expect(api.get('/auth/me')).resolves.toEqual({ id: 'user-1' });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [, refreshInit] = fetchMock.mock.calls[1];
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/auth\/refresh$/);
    expect(JSON.parse(refreshInit.body)).toEqual({ refreshToken: 'refresh-velho' });
    const [, retryInit] = fetchMock.mock.calls[2];
    expect(retryInit.headers.Authorization).toBe('Bearer token-novo');
    expect(getAccessToken()).toBe('token-novo');
    expect(getRefreshToken()).toBe('refresh-novo');
  });

  it('se o refresh_token também não vale, limpa a sessão, avisa e devolve o 401 original', async () => {
    setAccessToken('token-velho');
    setRefreshToken('refresh-velho');
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Token inválido ou expirado' }))
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Sessão expirada. Entre novamente.' }));

    await expect(api.get('/auth/users')).rejects.toMatchObject({ status: 401 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
    window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
  });

  it('refresh que falha por rede/503 mantém os tokens (podem voltar a valer)', async () => {
    setAccessToken('token-velho');
    setRefreshToken('refresh-velho');
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Token inválido ou expirado' }))
      .mockResolvedValueOnce(jsonResponse(503, { error: 'indisponível' }));

    await expect(api.get('/auth/users')).rejects.toMatchObject({ status: 401 });

    expect(getAccessToken()).toBe('token-velho');
    expect(getRefreshToken()).toBe('refresh-velho');
  });

  it('sem refresh_token guardado não tenta renovar', async () => {
    setAccessToken('token-velho');
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: 'Token inválido ou expirado' }));

    await expect(api.get('/auth/users')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('requisição pública (auth: false) nunca manda token nem tenta renovar', async () => {
    setAccessToken('token-velho');
    setRefreshToken('refresh-velho');
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: 'x' }));

    await expect(api.get('/menu/latest', { auth: false })).rejects.toBeInstanceOf(ApiError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it('várias requisições com 401 ao mesmo tempo fazem UMA renovação', async () => {
    setAccessToken('token-velho');
    setRefreshToken('refresh-velho');
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, { access_token: 'token-novo', refresh_token: 'refresh-novo' });
      }
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      return auth === 'Bearer token-novo'
        ? jsonResponse(200, { ok: true })
        : jsonResponse(401, { error: 'Token inválido ou expirado' });
    });

    await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);

    const refreshCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/auth/refresh')
    );
    expect(refreshCalls).toHaveLength(1);
  });

  it('erro sem corpo JSON vira ApiError com mensagem padrão', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));

    await expect(api.get('/menu/latest', { auth: false })).rejects.toMatchObject({
      status: 502,
      message: 'Erro 502 ao acessar /menu/latest',
    });
  });
});

describe('downloadAuthenticated — CSV cortado no teto (RF13)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    // jsdom não implementa object URLs
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [{ 'X-Truncated': 'true' }, true],
    [{}, false],
  ])('com os cabeçalhos %o, truncated = %s', async (headers, truncated) => {
    fetchMock.mockResolvedValueOnce(new Response('a;b\n1;2', { status: 200, headers }));
    await expect(downloadAuthenticated('/evaluations/export', 'x.csv')).resolves.toEqual({
      truncated,
    });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { login, refreshSession } from './auth.service';

// login() precisa distinguir "credencial inválida" (4xx do Supabase Auth) de
// "serviço indisponível" (projeto pausado, 5xx, sem rede) — antes tudo virava
// 401 e o usuário achava que tinha errado a senha (RF12).

const signInWithPassword = vi.fn();
const refreshSessionMock = vi.fn();

vi.mock('../lib/supabase', () => ({
  supabase: {},
  createUserAuthClient: () => ({
    auth: { signInWithPassword, refreshSession: refreshSessionMock },
  }),
}));

const session = { access_token: 'token-abc', refresh_token: 'refresh-abc', expires_in: 3600 };
const user = { id: 'user-1', email: 'fulano@example.com' };

describe('login', () => {
  beforeEach(() => {
    signInWithPassword.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('devolve o access_token quando as credenciais são válidas', async () => {
    signInWithPassword.mockResolvedValue({ data: { session, user }, error: null });

    await expect(login('fulano@example.com', 'senha-certa')).resolves.toEqual({
      access_token: 'token-abc',
      refresh_token: 'refresh-abc',
      expires_in: 3600,
      user: { id: 'user-1', email: 'fulano@example.com' },
    });
  });

  it.each([
    ['senha errada (400 invalid_credentials)', 400],
    ['e-mail não confirmado / dados inválidos (422)', 422],
    ['usuário bloqueado (403)', 403],
  ])('4xx do Supabase (%s) vira 401 "Credenciais inválidas"', async (_label, status) => {
    signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: { status, code: 'invalid_credentials', message: 'Invalid login credentials' },
    });

    await expect(login('fulano@example.com', 'errada')).rejects.toMatchObject({
      statusCode: 401,
      message: 'Credenciais inválidas',
    });
  });

  it('rate limit do Supabase (429) vira 429, não 401', async () => {
    signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: { status: 429, code: 'over_request_rate_limit', message: 'rate limit' },
    });

    await expect(login('fulano@example.com', 'senha')).rejects.toMatchObject({ statusCode: 429 });
  });

  it.each([
    ['projeto Supabase pausado (540)', { status: 540, message: 'Project paused' }],
    ['erro interno do Auth (500)', { status: 500, message: 'Internal error' }],
    [
      'sem rede (status 0)',
      { status: 0, name: 'AuthRetryableFetchError', message: 'fetch failed' },
    ],
    ['erro sem status', { name: 'AuthUnknownError', message: 'boom' }],
  ])('%s vira 503, nunca 401', async (_label, error) => {
    signInWithPassword.mockResolvedValue({ data: { session: null, user: null }, error });

    await expect(login('fulano@example.com', 'senha-certa')).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringContaining('indisponível'),
    });
  });

  it('resposta sem erro e sem sessão continua sendo 401', async () => {
    signInWithPassword.mockResolvedValue({ data: { session: null, user: null }, error: null });

    await expect(login('fulano@example.com', 'senha')).rejects.toMatchObject({ statusCode: 401 });
  });
});

// RF12 — renovação da sessão: o access_token do Supabase vence em 1 hora; sem
// refresh o admin era deslogado no meio do trabalho.
describe('refreshSession', () => {
  beforeEach(() => {
    refreshSessionMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('devolve a sessão nova (access_token e refresh_token renovados)', async () => {
    refreshSessionMock.mockResolvedValue({
      data: {
        session: { access_token: 'token-novo', refresh_token: 'refresh-novo', expires_in: 3600 },
        user,
      },
      error: null,
    });

    await expect(refreshSession('refresh-abc')).resolves.toEqual({
      access_token: 'token-novo',
      refresh_token: 'refresh-novo',
      expires_in: 3600,
      user: { id: 'user-1', email: 'fulano@example.com' },
    });
    expect(refreshSessionMock).toHaveBeenCalledWith({ refresh_token: 'refresh-abc' });
  });

  it('refresh_token vencido/já usado (4xx) vira 401', async () => {
    refreshSessionMock.mockResolvedValue({
      data: { session: null, user: null },
      error: { status: 400, code: 'refresh_token_not_found', message: 'Invalid Refresh Token' },
    });

    await expect(refreshSession('refresh-velho')).rejects.toMatchObject({ statusCode: 401 });
  });

  it('Auth fora do ar (5xx) vira 503, não 401', async () => {
    refreshSessionMock.mockResolvedValue({
      data: { session: null, user: null },
      error: { status: 502, message: 'Bad Gateway' },
    });

    await expect(refreshSession('refresh-abc')).rejects.toMatchObject({ statusCode: 503 });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { login, refreshSession, resetPassword, sessionAuthMethods, signup } from './auth.service';

// login() precisa distinguir "credencial inválida" (4xx do Supabase Auth) de
// "serviço indisponível" (projeto pausado, 5xx, sem rede) — antes tudo virava
// 401 e o usuário achava que tinha errado a senha (RF12).

const signInWithPassword = vi.fn();
const refreshSessionMock = vi.fn();
const createUser = vi.fn();
const deleteUser = vi.fn();
const profileInsert = vi.fn();
const getUser = vi.fn();
const updateUserById = vi.fn();

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: (...a: unknown[]) => getUser(...a),
      admin: {
        createUser: (...a: unknown[]) => createUser(...a),
        deleteUser: (...a: unknown[]) => deleteUser(...a),
        updateUserById: (...a: unknown[]) => updateUserById(...a),
      },
    },
    from: () => ({ insert: (...a: unknown[]) => profileInsert(...a) }),
  },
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

// RF12 — criação de conta pela aba Admin: toda conta nasce como `usuario`;
// só um admin promove depois (updateUserRole, rota admin-only).
describe('signup', () => {
  beforeEach(() => {
    createUser.mockReset();
    deleteUser.mockReset();
    profileInsert.mockReset().mockResolvedValue({ error: null });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('cria o usuário no Auth e o perfil com papel usuario', async () => {
    createUser.mockResolvedValue({ data: { user }, error: null });

    await expect(
      signup({ email: 'fulano@example.com', password: 'senha-forte-1', name: 'Fulano' })
    ).resolves.toEqual({
      id: 'user-1',
      email: 'fulano@example.com',
      name: 'Fulano',
      role: 'usuario',
    });

    expect(profileInsert).toHaveBeenCalledWith({ id: 'user-1', name: 'Fulano', role: 'usuario' });
  });

  it('e-mail já cadastrado vira 409 com mensagem em português', async () => {
    createUser.mockResolvedValue({
      data: { user: null },
      error: {
        code: 'email_exists',
        status: 422,
        message: 'A user with this email address has already been registered',
      },
    });

    await expect(
      signup({ email: 'fulano@example.com', password: 'senha-forte-1', name: 'Fulano' })
    ).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringMatching(/Já existe uma conta/),
    });
    expect(profileInsert).not.toHaveBeenCalled();
  });

  it('se o perfil não puder ser criado, apaga o usuário do Auth (sem conta órfã)', async () => {
    createUser.mockResolvedValue({ data: { user }, error: null });
    profileInsert.mockResolvedValue({ error: { message: 'boom' } });

    await expect(
      signup({ email: 'fulano@example.com', password: 'senha-forte-1', name: 'Fulano' })
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(deleteUser).toHaveBeenCalledWith('user-1');
  });
});

// JWT de teste no formato do Supabase Auth (só o payload importa aqui: a
// assinatura é conferida pelo getUser, que nos testes é mockado).
function jwtWithAmr(amr: unknown) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({ sub: 'user-1', amr })}.assinatura`;
}

// RF12 — redefinição pelo link do e-mail. O link abre uma sessão "otp"; a
// sessão do painel é "password" e não pode trocar a senha sem a senha atual
// (isso é POST /auth/change-password).
describe('resetPassword', () => {
  beforeEach(() => {
    getUser.mockReset().mockResolvedValue({ data: { user }, error: null });
    updateUserById.mockReset().mockResolvedValue({ data: {}, error: null });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('token do link de recuperação (amr otp) troca a senha', async () => {
    const token = jwtWithAmr([{ method: 'otp', timestamp: 1 }]);

    await expect(resetPassword(token, 'senha-nova-123')).resolves.toBeUndefined();
    expect(updateUserById).toHaveBeenCalledWith('user-1', { password: 'senha-nova-123' });
  });

  it('token da sessão do painel (amr password) é recusado — sem trocar a senha', async () => {
    const token = jwtWithAmr([{ method: 'password', timestamp: 1 }]);

    await expect(resetPassword(token, 'senha-nova-123')).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('token que o Supabase não reconhece é 401', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { status: 401 } });

    await expect(resetPassword('token-velho', 'senha-nova-123')).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(updateUserById).not.toHaveBeenCalled();
  });
});

describe('sessionAuthMethods', () => {
  it('lê o amr como lista de objetos (Supabase) ou de textos (RFC 8176)', () => {
    expect(sessionAuthMethods(jwtWithAmr([{ method: 'password' }, { method: 'otp' }]))).toEqual([
      'password',
      'otp',
    ]);
    expect(sessionAuthMethods(jwtWithAmr(['otp']))).toEqual(['otp']);
  });

  it('token sem amr ou que não decodifica devolve lista vazia', () => {
    expect(sessionAuthMethods(jwtWithAmr(undefined))).toEqual([]);
    expect(sessionAuthMethods('nao-e-um-jwt')).toEqual([]);
    expect(sessionAuthMethods('a.%%%.c')).toEqual([]);
  });
});

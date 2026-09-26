import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../index';

// Testes de integração da "parede" de autorização (RNF Segurança): sobem o app
// Express de verdade (rotas + middleware requireAuth/requireAdmin) via
// supertest e mockam só a borda com o Supabase. O que se garante aqui é que
// nenhuma rota administrativa fica acessível sem token válido + papel admin —
// exatamente o tipo de regressão que um teste unitário do middleware sozinho
// não pegaria (ex.: alguém remover requireAdmin de uma rota).

const mocks = vi.hoisted(() => {
  // index.ts só chama app.listen() quando VERCEL não está definido; sem isso
  // importar o app nos testes abriria uma porta de verdade.
  process.env.VERCEL = '1';

  return {
    getUser: vi.fn(),
    // resolve tanto o perfil lido pelo requireAuth quanto o retorno de
    // insert/upsert/delete dos services nos caminhos de sucesso.
    single: vi.fn(),
  };
});

vi.mock('../lib/supabase', () => {
  function makeBuilder() {
    const builder: Record<string, unknown> = {};

    for (const method of [
      'select',
      'eq',
      'order',
      'limit',
      'gte',
      'lte',
      'insert',
      'update',
      'upsert',
      'delete',
    ]) {
      builder[method] = () => builder;
    }

    builder.single = () => mocks.single();
    builder.maybeSingle = () => mocks.single();
    // consultas de lista terminam sem single(): o builder é "thenable".
    builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null }).then(resolve, reject);

    return builder;
  }

  return {
    supabase: {
      from: () => makeBuilder(),
      auth: {
        getUser: mocks.getUser,
        admin: {
          listUsers: async () => ({ data: { users: [] }, error: null }),
          getUserById: async () => ({
            data: { user: { email: 'fulano@example.com' } },
            error: null,
          }),
        },
      },
    },
    createUserAuthClient: () => ({ auth: {} }),
  };
});

type Method = 'get' | 'post' | 'patch' | 'delete';

function call(method: Method, path: string) {
  return request(app)[method](path);
}

function authenticateAs(role: 'admin' | 'usuario') {
  mocks.getUser.mockResolvedValue({
    data: { user: { id: 'user-1', email: 'fulano@example.com' } },
    error: null,
  });
  mocks.single.mockResolvedValue({ data: { name: 'Fulano', role }, error: null });
}

// Toda rota que exige papel admin, com o método/path/body que passaria da
// validação de input caso a autorização deixasse passar.
const adminRoutes: { method: Method; path: string; body?: object; okStatus: number }[] = [
  {
    method: 'post',
    path: '/menu',
    body: { date: '2026-09-10', meal: 'almoco', mainDish: 'Arroz e feijão' },
    okStatus: 201,
  },
  { method: 'delete', path: '/menu/entrada-1', okStatus: 204 },
  { method: 'get', path: '/reviews', okStatus: 200 },
  { method: 'get', path: '/reviews/summary', okStatus: 200 },
  { method: 'get', path: '/reviews/export', okStatus: 200 },
  { method: 'get', path: '/auth/users', okStatus: 200 },
  {
    method: 'patch',
    path: '/auth/users/user-2/role',
    body: { role: 'admin' },
    okStatus: 200,
  },
];

function send(route: (typeof adminRoutes)[number]) {
  const req = call(route.method, route.path);
  return route.body ? req.send(route.body) : req;
}

beforeEach(() => {
  mocks.getUser.mockReset();
  mocks.single.mockReset();
  mocks.single.mockResolvedValue({ data: { id: 'registro-1' }, error: null });
});

describe('rotas públicas (não exigem login)', () => {
  it('GET /health responde 200', async () => {
    const res = await call('get', '/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /menu (RF03/RF04) responde sem token', async () => {
    const res = await call('get', '/menu?date=2026-09-10');
    expect(res.status).toBe(200);
  });

  it('GET /menu/latest (RF15) responde sem token', async () => {
    const res = await call('get', '/menu/latest');
    expect(res.status).toBe(200);
  });

  it('POST /reviews (RF05/RF14) aceita avaliação anônima sem token', async () => {
    const res = await call('post', '/reviews').send({
      date: '2026-09-10',
      meal: 'almoco',
      rating: 5,
      anonymous: true,
    });
    expect(res.status).toBe(201);
  });

  it('POST /reviews valida o input mesmo sendo público', async () => {
    const res = await call('post', '/reviews').send({
      date: '2026-09-10',
      meal: 'almoco',
      rating: 9,
    });
    expect(res.status).toBe(400);
  });
});

describe('sem token', () => {
  it.each(adminRoutes)('$method $path devolve 401', async (route) => {
    const res = await send(route);
    expect(res.status).toBe(401);
  });

  it('GET /auth/me devolve 401', async () => {
    const res = await call('get', '/auth/me');
    expect(res.status).toBe(401);
  });

  it('header Authorization fora do formato Bearer devolve 401', async () => {
    const res = await call('get', '/auth/users').set('Authorization', 'Basic dXNlcjpwYXNz');
    expect(res.status).toBe(401);
  });
});

describe('token inválido ou expirado', () => {
  it.each(adminRoutes)('$method $path devolve 401', async (route) => {
    // resposta real do Supabase Auth para JWT inválido: AuthApiError 403 bad_jwt
    mocks.getUser.mockResolvedValue({
      data: { user: null },
      error: { name: 'AuthApiError', status: 403, code: 'bad_jwt', message: 'invalid JWT' },
    });

    const res = await send(route).set('Authorization', 'Bearer token-invalido');
    expect(res.status).toBe(401);
    expect(mocks.getUser).toHaveBeenCalledWith('token-invalido');
  });
});

describe('Supabase indisponível (não pode virar 401/403 — o frontend desloga no 401)', () => {
  it.each([
    ['projeto pausado / gateway ruim (502)', { name: 'AuthRetryableFetchError', status: 502 }],
    ['erro interno do Auth (500)', { name: 'AuthApiError', status: 500 }],
    ['sem rede (status 0)', { name: 'AuthRetryableFetchError', status: 0 }],
    ['erro sem status', { name: 'AuthUnknownError' }],
    ['rate limit do Supabase (429)', { name: 'AuthApiError', status: 429 }],
  ])('getUser com %s devolve 503', async (_label, authError) => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: authError });

    const res = await call('get', '/auth/me').set('Authorization', 'Bearer token-valido');

    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/indisponível/);
  });

  it.each(adminRoutes)('$method $path devolve 503 com o Auth fora do ar', async (route) => {
    mocks.getUser.mockResolvedValue({
      data: { user: null },
      error: { name: 'AuthRetryableFetchError', status: 502 },
    });

    const res = await send(route).set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(503);
  });

  it('erro do banco ao carregar o perfil devolve 503, não 403 "perfil não encontrado"', async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'fulano@example.com' } },
      error: null,
    });
    mocks.single.mockResolvedValue({
      data: null,
      error: { code: '', message: '<!DOCTYPE html> 521: Web server is down' },
    });

    const res = await call('get', '/auth/me').set('Authorization', 'Bearer token-valido');

    expect(res.status).toBe(503);
  });
});

describe('token válido, mas usuário sem perfil em profiles', () => {
  it('devolve 403 (não confia só no Supabase Auth)', async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'fulano@example.com' } },
      error: null,
    });
    // resposta real do PostgREST quando .single() não encontra linha
    mocks.single.mockResolvedValue({
      data: null,
      error: { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' },
    });

    const res = await call('get', '/auth/users').set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(403);
  });
});

describe('usuário logado com papel "usuario"', () => {
  beforeEach(() => authenticateAs('usuario'));

  it.each(adminRoutes)('$method $path devolve 403', async (route) => {
    const res = await send(route).set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(403);
  });

  it('GET /auth/me devolve o próprio perfil', async () => {
    const res = await call('get', '/auth/me').set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 'user-1', name: 'Fulano', role: 'usuario' });
  });
});

describe('usuário logado com papel "admin"', () => {
  beforeEach(() => authenticateAs('admin'));

  it.each(adminRoutes)('$method $path passa pela autorização', async (route) => {
    const res = await send(route).set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(route.okStatus);
  });

  it('POST /menu aceita nutritionInfo válido e barra o inválido (RF01/RF02)', async () => {
    const base = { date: '2026-09-10', meal: 'almoco', mainDish: 'Arroz e feijão' };

    const ok = await call('post', '/menu')
      .set('Authorization', 'Bearer token-valido')
      .send({ ...base, nutritionInfo: { calorias: 650, alergenos: ['glúten'] } });
    expect(ok.status).toBe(201);

    for (const nutritionInfo of [{ calorias: -5 }, { sodio: 10 }, 'muita caloria', [1]]) {
      const res = await call('post', '/menu')
        .set('Authorization', 'Bearer token-valido')
        .send({ ...base, nutritionInfo });
      expect(res.status, JSON.stringify(nutritionInfo)).toBe(400);
    }
  });

  it('PATCH /auth/users/:id/role chega até a validação de input (400 com role inválido)', async () => {
    const res = await call('patch', '/auth/users/user-2/role')
      .set('Authorization', 'Bearer token-valido')
      .send({ role: 'superadmin' });
    expect(res.status).toBe(400);
  });
});

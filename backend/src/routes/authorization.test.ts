import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../index';
import { authLimiter } from '../middleware/rateLimit';
import { todayInRuTimeZone } from '../utils/dates';
import { ADMIN_PERMISSIONS, AdminPermission, UserRole } from '../types/profile';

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
  // push desligado nos testes mesmo se o backend/.env local tiver chaves
  // VAPID (o dotenv não sobrescreve variável já definida)
  process.env.VAPID_PUBLIC_KEY = '';
  process.env.VAPID_PRIVATE_KEY = '';

  return {
    getUser: vi.fn(),
    // resolve tanto o perfil lido pelo requireAuth quanto o retorno de
    // insert/upsert/delete dos services nos caminhos de sucesso.
    single: vi.fn(),
    // consultas de lista (sem single()) e chamadas RPC
    list: vi.fn(),
    rpc: vi.fn(),
    // Supabase Storage (imagens das denúncias)
    storageFrom: vi.fn(),
    upload: vi.fn(),
    remove: vi.fn(),
    createSignedUrls: vi.fn(),
    // troca de senha (RF12): confere a senha atual e grava a nova
    signInWithPassword: vi.fn(),
    updateUserById: vi.fn(),
    // contas por convite, encerramento de sessão e usuários do Auth (RF12)
    inviteUserByEmail: vi.fn(),
    deleteUser: vi.fn(),
    signOut: vi.fn(),
    listUsers: vi.fn(),
    getUserById: vi.fn(),
    // toda escrita, com a tabela: o log do painel (admin_audit_log) é
    // conferido por aqui
    insert: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
  };
});

vi.mock('../lib/supabase', () => {
  function makeBuilder(table: string) {
    const builder: Record<string, unknown> = {};

    for (const method of [
      'select',
      'eq',
      'order',
      'limit',
      'gte',
      'lte',
      'or',
      'in',
      'range',
      'not',
      'neq',
      'lt',
      'delete',
    ]) {
      builder[method] = () => builder;
    }

    builder.insert = (payload: unknown) => {
      mocks.insert(table, payload);
      return builder;
    };
    builder.update = (payload: unknown) => {
      mocks.update(table, payload);
      return builder;
    };
    builder.upsert = (payload: unknown, options?: unknown) => {
      mocks.upsert(table, payload, options);
      return builder;
    };
    builder.single = () => mocks.single();
    builder.maybeSingle = () => mocks.single();
    // consultas de lista terminam sem single(): o builder é "thenable".
    builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve(mocks.list()).then(resolve, reject);

    return builder;
  }

  return {
    supabase: {
      from: (table: string) => makeBuilder(table),
      rpc: mocks.rpc,
      storage: {
        from: (bucket: string) => {
          mocks.storageFrom(bucket);
          return {
            upload: mocks.upload,
            remove: mocks.remove,
            createSignedUrls: mocks.createSignedUrls,
          };
        },
      },
      auth: {
        getUser: mocks.getUser,
        admin: {
          listUsers: mocks.listUsers,
          getUserById: mocks.getUserById,
          updateUserById: mocks.updateUserById,
          inviteUserByEmail: mocks.inviteUserByEmail,
          deleteUser: mocks.deleteUser,
          signOut: mocks.signOut,
        },
      },
    },
    createUserAuthClient: () => ({
      auth: {
        signInWithPassword: mocks.signInWithPassword,
        refreshSession: async () => ({
          data: {
            session: {
              access_token: 'token-novo',
              refresh_token: 'refresh-novo',
              expires_in: 3600,
            },
            user: { id: 'user-1', email: 'fulano@example.com' },
          },
          error: null,
        }),
      },
    }),
  };
});

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

// RPC do relatório (sql/024) num período sem avaliações
const EMPTY_FACTS = {
  total: 0,
  withComment: 0,
  answersTotal: 0,
  withAttachments: 0,
  attachments: 0,
  sameDay: 0,
  indexSum: 0,
  indexN: 0,
  treatment: {
    reports: 0,
    recebida: 0,
    em_apuracao: 0,
    resolvida: 0,
    withAttachments: 0,
    resolutionCount: 0,
    resolutionDaysSum: 0,
    resolvedWithinSla: 0,
    open: 0,
    openOverSla: 0,
    oldestOpenDays: null,
  },
  slots: [],
  questions: [],
  dayQuestions: [],
};

function call(method: Method, path: string) {
  return request(app)[method](path);
}

function authenticateAs(role: UserRole, permissions: AdminPermission[] = [], isSuperAdmin = false) {
  mocks.getUser.mockResolvedValue({
    data: { user: { id: 'user-1', email: 'fulano@example.com' } },
    error: null,
  });
  mocks.single.mockResolvedValue({
    data: { name: 'Fulano', role, permissions, is_super_admin: isSuperAdmin },
    error: null,
  });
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
  {
    method: 'post',
    path: '/menu/bulk',
    body: { entries: [{ date: '2026-09-10', meal: 'almoco', mainDish: 'Arroz e feijão' }] },
    okStatus: 201,
  },
  { method: 'delete', path: '/menu/entrada-1', okStatus: 204 },
  {
    method: 'put',
    path: '/menu/settings',
    body: {
      fixedItems: ['Arroz', 'Feijão'],
      nutritionist: 'Fulana CRN 1',
      notice: 'Sujeito a alteração',
    },
    okStatus: 200,
  },
  { method: 'get', path: '/evaluations', okStatus: 200 },
  { method: 'get', path: '/evaluations/report', okStatus: 200 },
  { method: 'get', path: '/evaluations/export', okStatus: 200 },
  {
    method: 'patch',
    path: '/evaluations/ev-1/treatment',
    body: { status: 'resolvida', note: 'Limpeza reforçada no dia seguinte.' },
    okStatus: 200,
  },
  { method: 'get', path: '/evaluations/ev-1/report-events', okStatus: 200 },
  { method: 'get', path: '/questions', okStatus: 200 },
  {
    method: 'post',
    path: '/questions',
    body: {
      code: 'sobremesa',
      indicatorId: '22222222-2222-4222-8222-222222222222',
      prompt: 'Como estava?',
      answerTypeId: '11111111-1111-4111-8111-111111111111',
    },
    okStatus: 201,
  },
  { method: 'get', path: '/questions/indicators', okStatus: 200 },
  { method: 'post', path: '/questions/indicators', body: { name: 'Sobremesa' }, okStatus: 201 },
  { method: 'patch', path: '/questions/indicators/i-1', body: { active: false }, okStatus: 200 },
  { method: 'patch', path: '/questions/q-1', body: { active: false }, okStatus: 200 },
  { method: 'post', path: '/questions/q-1/reasons', body: { label: 'Fria' }, okStatus: 201 },
  { method: 'patch', path: '/questions/reasons/r-1', body: { active: false }, okStatus: 200 },
  { method: 'get', path: '/questions/settings', okStatus: 200 },
  { method: 'put', path: '/questions/settings', body: { retroDays: 5 }, okStatus: 200 },
  { method: 'get', path: '/answer-types', okStatus: 200 },
  {
    method: 'post',
    path: '/answer-types',
    body: {
      name: 'Temperatura',
      options: [
        { label: 'Adequada', score: 1 },
        { label: 'Fria', score: 0, negative: true },
      ],
    },
    okStatus: 201,
  },
  { method: 'patch', path: '/answer-types/t-1', body: { name: 'Temp.' }, okStatus: 200 },
  { method: 'delete', path: '/answer-types/t-1', okStatus: 204 },
  {
    method: 'post',
    path: '/answer-types/t-1/options',
    body: { label: 'Morna', score: 0.5 },
    okStatus: 201,
  },
  { method: 'patch', path: '/answer-types/options/o-1', body: { active: false }, okStatus: 200 },
  { method: 'get', path: '/auth/users', okStatus: 200 },
  {
    method: 'post',
    path: '/auth/users/invite',
    body: { email: 'nova@example.com', name: 'Nova Pessoa', role: 'admin' },
    okStatus: 201,
  },
  { method: 'delete', path: '/auth/users/user-3/invite', okStatus: 204 },
  {
    method: 'patch',
    path: '/auth/users/user-2/role',
    body: { role: 'admin' },
    okStatus: 200,
  },
  { method: 'get', path: '/notifications/admin', okStatus: 200 },
  {
    method: 'post',
    path: '/notifications',
    body: { title: 'RU fechado', body: 'Feriado de 12/10.' },
    okStatus: 201,
  },
  { method: 'delete', path: '/notifications/aviso-1', okStatus: 204 },
  { method: 'get', path: '/auth/assignees', okStatus: 200 },
  { method: 'get', path: '/production?from=2026-10-26&to=2026-11-01', okStatus: 200 },
  {
    method: 'put',
    path: '/production',
    body: { entries: [{ date: '2026-10-27', meal: 'almoco', servedCount: 480 }] },
    okStatus: 200,
  },
  { method: 'get', path: '/comment-themes', okStatus: 200 },
  { method: 'get', path: '/comment-themes/report', okStatus: 200 },
  {
    method: 'post',
    path: '/comment-themes',
    body: { label: 'Bebidas', keywords: ['suco', 'café'] },
    okStatus: 201,
  },
  { method: 'patch', path: '/comment-themes/t-9', body: { active: false }, okStatus: 200 },
  { method: 'get', path: '/dishes', okStatus: 200 },
  {
    method: 'post',
    path: '/dishes',
    body: { category: 'carne', name: 'Frango xadrez' },
    okStatus: 201,
  },
  { method: 'patch', path: '/dishes/prato-1', body: { active: false }, okStatus: 200 },
];

// RF12 — aba do painel que libera cada rota para a nutricionista (qualquer
// uma da lista basta). 'admin' = só admin, nunca liberável.
const routePermissions: Record<string, AdminPermission[] | 'admin'> = {
  'post /menu': ['cardapio'],
  'post /menu/bulk': ['cardapio'],
  'delete /menu/entrada-1': ['cardapio'],
  'put /menu/settings': ['cardapio'],
  'get /evaluations': ['historico', 'denuncias'],
  'get /evaluations/report': ['dashboard'],
  'get /evaluations/export': ['historico', 'denuncias'],
  'patch /evaluations/ev-1/treatment': ['denuncias'],
  'get /evaluations/ev-1/report-events': ['denuncias'],
  'get /questions': ['dashboard', 'historico', 'denuncias', 'perguntas'],
  'post /questions': ['perguntas'],
  'patch /questions/q-1': ['perguntas'],
  'post /questions/q-1/reasons': ['perguntas'],
  'patch /questions/reasons/r-1': ['perguntas'],
  'get /questions/indicators': ['dashboard', 'historico', 'denuncias', 'perguntas'],
  'post /questions/indicators': ['perguntas'],
  'patch /questions/indicators/i-1': ['perguntas'],
  'get /questions/settings': ['dashboard', 'perguntas'],
  'put /questions/settings': ['perguntas'], // body manda retroDays
  'get /answer-types': ['dashboard', 'historico', 'denuncias', 'perguntas'],
  'post /answer-types': ['perguntas'],
  'patch /answer-types/t-1': ['perguntas'],
  'delete /answer-types/t-1': ['perguntas'],
  'post /answer-types/t-1/options': ['perguntas'],
  'patch /answer-types/options/o-1': ['perguntas'],
  'get /auth/users': 'admin',
  'post /auth/users/invite': 'admin',
  'delete /auth/users/user-3/invite': 'admin',
  'patch /auth/users/user-2/role': 'admin',
  'get /notifications/admin': ['avisos'],
  'post /notifications': ['avisos'],
  'delete /notifications/aviso-1': ['avisos'],
  'get /auth/assignees': ['denuncias'],
  'get /production?from=2026-10-26&to=2026-11-01': ['cardapio', 'dashboard'],
  'put /production': ['cardapio'],
  'get /comment-themes': ['dashboard', 'perguntas'],
  'get /comment-themes/report': ['dashboard'],
  'post /comment-themes': ['perguntas'],
  'patch /comment-themes/t-9': ['perguntas'],
  'get /dishes': ['cardapio'],
  'post /dishes': ['cardapio'],
  'patch /dishes/prato-1': ['cardapio'],
};

const permissionOf = (route: (typeof adminRoutes)[number]) =>
  routePermissions[`${route.method} ${route.path}`];

function send(route: (typeof adminRoutes)[number]) {
  const req = call(route.method, route.path);
  return route.body ? req.send(route.body) : req;
}

beforeEach(() => {
  // o limite de 10 tentativas/15 min das rotas de senha é por IP e vive no
  // processo: este arquivo passa de 10 chamadas a /auth/* (login,
  // change-password), então zera a contagem do supertest a cada teste —
  // o limiter em si é testado em rateLimit.test.ts
  for (const ip of ['::ffff:127.0.0.1', '127.0.0.1', '::1']) authLimiter.resetKey(ip);
  mocks.getUser.mockReset();
  mocks.single.mockReset();
  mocks.single.mockResolvedValue({ data: { id: 'registro-1' }, error: null });
  mocks.list.mockReset();
  mocks.list.mockReturnValue({ data: [], error: null });
  mocks.insert.mockReset();
  mocks.update.mockReset();
  mocks.upsert.mockReset();
  mocks.rpc.mockReset();
  // nome diferente por chamada: check_and_increment_daily_limit (RF14, limite
  // diário por aparelho e teto por IP) decide passo a passo antes de
  // submit_evaluation_v2 (a gravação).
  mocks.rpc.mockImplementation((fn: string) =>
    fn === 'check_and_increment_daily_limit'
      ? Promise.resolve({ data: true, error: null })
      : fn === 'evaluation_report_facts'
        ? Promise.resolve({ data: EMPTY_FACTS, error: null })
        : Promise.resolve({ data: 'avaliacao-1', error: null })
  );
  for (const fn of [mocks.storageFrom, mocks.upload, mocks.remove, mocks.createSignedUrls]) {
    fn.mockReset();
  }
  mocks.upload.mockResolvedValue({ data: {}, error: null });
  mocks.remove.mockResolvedValue({ data: [], error: null });
  mocks.createSignedUrls.mockResolvedValue({ data: [], error: null });
  mocks.signInWithPassword.mockReset();
  mocks.signInWithPassword.mockResolvedValue({ data: { session: {} }, error: null });
  mocks.updateUserById.mockReset();
  mocks.updateUserById.mockResolvedValue({ data: {}, error: null });
  mocks.inviteUserByEmail.mockReset();
  mocks.inviteUserByEmail.mockResolvedValue({
    data: { user: { id: 'user-3', email: 'nova@example.com', email_confirmed_at: null } },
    error: null,
  });
  mocks.deleteUser.mockReset();
  mocks.deleteUser.mockResolvedValue({ data: {}, error: null });
  mocks.signOut.mockReset();
  mocks.signOut.mockResolvedValue({ data: null, error: null });
  // contas ativas (e-mail confirmado): user-1 é quem está logado nos testes
  mocks.listUsers.mockReset();
  mocks.listUsers.mockResolvedValue({
    data: {
      users: [
        { id: 'user-1', email: 'fulano@example.com', email_confirmed_at: '2026-09-01T00:00:00Z' },
        { id: 'user-2', email: 'beltrano@example.com', email_confirmed_at: '2026-09-01T00:00:00Z' },
      ],
    },
    error: null,
  });
  // por padrão, um convite ainda não aceito (e-mail não confirmado)
  mocks.getUserById.mockReset();
  mocks.getUserById.mockResolvedValue({
    data: { user: { email: 'fulano@example.com', email_confirmed_at: null } },
    error: null,
  });
});

// "JPEG" mínimo (só o cabeçalho) — o backend decide o tipo pelos bytes.
const JPEG_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');

// Pergunta ativa como o Supabase devolve em GET /evaluations/form.
const comida = {
  id: 'q-comida',
  code: 'comida',
  dimension: 'Comida',
  prompt: 'Como estava a comida?',
  answer_type_id: 't-escala',
  required: true,
  position: 10,
  active: true,
  answer_types: {
    id: 't-escala',
    code: 'escala',
    name: 'Ótimo a Péssimo',
    position: 10,
    answer_options: [
      {
        id: 'o-bom',
        answer_type_id: 't-escala',
        value: 'bom',
        label: 'Bom',
        score: 4,
        negative: false,
        position: 10,
        active: true,
      },
      {
        id: 'o-ruim',
        answer_type_id: 't-escala',
        value: 'ruim',
        label: 'Ruim',
        score: 2,
        negative: true,
        position: 20,
        active: true,
      },
    ],
  },
  question_reasons: [
    { id: 'r-fria', question_id: 'q-comida', label: 'Comida fria', position: 10, active: true },
  ],
};

function evaluation(overrides: object = {}) {
  return {
    mealDate: todayInRuTimeZone(),
    meal: 'almoco',
    deviceId: 'aparelho-de-teste-123',
    answers: [{ questionId: 'q-comida', optionId: 'o-bom' }],
    ...overrides,
  };
}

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

  it('GET /menu/settings (RF03) responde sem token, com o padrão quando nada foi gravado', async () => {
    const res = await call('get', '/menu/settings');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      fixedItems: ['Arroz branco', 'Arroz integral', 'Feijão', 'Proteína vegetal'],
      nutritionist: '',
      notice: 'Cardápio sujeito a alteração.',
    });
  });

  it('GET /menu/settings devolve o que está gravado em app_settings', async () => {
    mocks.list.mockReturnValue({
      data: [
        { key: 'cardapio_itens_fixos', value: ['Arroz', 'Feijão'] },
        { key: 'cardapio_nutricionista', value: 'Fulana CRN 1' },
      ],
      error: null,
    });
    const res = await call('get', '/menu/settings');
    expect(res.body).toEqual({
      fixedItems: ['Arroz', 'Feijão'],
      nutritionist: 'Fulana CRN 1',
      notice: 'Cardápio sujeito a alteração.',
    });
  });

  it('GET /notifications (RF15) lista os avisos em vigor sem token', async () => {
    mocks.list.mockReturnValue({
      data: [
        {
          id: 'aviso-1',
          title: 'RU fechado',
          body: 'Feriado.',
          priority: 'importante',
          action: null,
          created_at: '2026-10-01T15:00:00Z',
          expires_at: null,
          push_sent: 12,
          push_failed: 0,
          profiles: { name: 'Admin' },
        },
      ],
      error: null,
    });
    const res = await call('get', '/notifications');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        id: 'aviso-1',
        title: 'RU fechado',
        body: 'Feriado.',
        priority: 'importante',
        action: null,
        createdAt: '2026-10-01T15:00:00Z',
        expiresAt: null,
      },
    ]);
    // o público não vê quem escreveu nem as estatísticas de envio
    expect(JSON.stringify(res.body)).not.toMatch(/Admin|push/);
  });

  it('GET /notifications/push/config responde sem token (push desligado sem VAPID)', async () => {
    const res = await call('get', '/notifications/push/config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ enabled: false, publicKey: null });
  });

  it('POST /notifications/push/subscriptions recusa endpoint fora dos serviços de push', async () => {
    const res = await call('post', '/notifications/push/subscriptions').send({
      endpoint: 'https://169.254.169.254/latest/meta-data',
      keys: {
        p256dh: Buffer.alloc(65, 4).toString('base64url'),
        auth: Buffer.alloc(16, 7).toString('base64url'),
      },
    });
    expect(res.status).toBe(400);
  });

  it('POST /notifications/push/subscriptions válida devolve 503 com push desligado', async () => {
    const res = await call('post', '/notifications/push/subscriptions').send({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: {
        p256dh: Buffer.alloc(65, 4).toString('base64url'),
        auth: Buffer.alloc(16, 7).toString('base64url'),
      },
    });
    expect(res.status).toBe(503);
  });

  it('GET /evaluations/form responde sem token', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    const res = await call('get', '/evaluations/form');
    expect(res.status).toBe(200);
    expect(res.body.questions[0]).toMatchObject({ code: 'comida', reasons: [{ id: 'r-fria' }] });
    expect(res.body.retroDays).toBe(3);
  });

  it('POST /evaluations (RF05/RF14) aceita avaliação anônima sem token', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    const res = await call('post', '/evaluations').send(evaluation());
    expect(res.status).toBe(201);

    const submitCall = mocks.rpc.mock.calls.find(([fn]) => fn === 'submit_evaluation_v2');
    const args = submitCall?.[1];
    expect(args.p_dedupe_key).toMatch(/^d:/); // hash do aparelho, não o id
    expect(JSON.stringify(args)).not.toContain('aparelho-de-teste-123');
  });

  it('POST /evaluations valida o input mesmo sendo público', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    const res = await call('post', '/evaluations').send(
      evaluation({ answers: [{ questionId: 'q-comida', optionId: 'o-ruim' }] }) // sem motivo
    );
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/O que aconteceu|Informe/);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('POST /evaluations repetida para a mesma refeição devolve 409', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    // só submit_evaluation_v2 falha com duplicidade; os limites diários seguem liberando
    mocks.rpc.mockImplementation((fn: string) =>
      fn === 'check_and_increment_daily_limit'
        ? Promise.resolve({ data: true, error: null })
        : Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } })
    );
    const res = await call('post', '/evaluations').send(evaluation());
    expect(res.status).toBe(409);
  });

  it('POST /evaluations repetida (409) devolve as vagas do aparelho e da rede', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === 'check_and_increment_daily_limit')
        return Promise.resolve({ data: true, error: null });
      if (fn === 'release_daily_limit') return Promise.resolve({ data: null, error: null });
      return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } });
    });

    const res = await call('post', '/evaluations').send(evaluation());

    expect(res.status).toBe(409);
    const released = mocks.rpc.mock.calls
      .filter(([fn]) => fn === 'release_daily_limit')
      .map(([, args]) => args);
    expect(released).toEqual(
      expect.arrayContaining([
        { p_key: expect.stringMatching(/^d:/), p_day: todayInRuTimeZone() },
        { p_key: expect.stringMatching(/^ip:/), p_day: todayInRuTimeZone() },
      ])
    );
    expect(released).toHaveLength(2);
  });

  it('POST /evaluations bem-sucedida NÃO devolve vaga de limite diário', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });

    const res = await call('post', '/evaluations').send(evaluation());

    expect(res.status).toBe(201);
    expect(mocks.rpc).not.toHaveBeenCalledWith('release_daily_limit', expect.anything());
  });

  it('POST /evaluations com data inexistente no calendário devolve 400, não 500', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    const res = await call('post', '/evaluations').send(evaluation({ mealDate: '2026-02-31' }));
    expect(res.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('POST /evaluations devolve 429 quando o APARELHO já atingiu o limite diário', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    mocks.rpc.mockImplementation((fn: string, args: { p_key?: string }) =>
      fn === 'check_and_increment_daily_limit'
        ? Promise.resolve({ data: !args.p_key?.startsWith('d:'), error: null }) // aparelho no limite
        : Promise.resolve({ data: 'avaliacao-1', error: null })
    );

    const res = await call('post', '/evaluations').send(evaluation());

    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(/neste aparelho/i);
    // não chega a subir nada, a gravar a avaliação, nem a gastar a cota da rede
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalledWith('submit_evaluation_v2', expect.anything());
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it('POST /evaluations devolve 429 quando a REDE já atingiu o teto diário e devolve a vaga do aparelho', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    mocks.rpc.mockImplementation((fn: string, args: { p_key?: string }) => {
      if (fn === 'check_and_increment_daily_limit')
        return Promise.resolve({ data: !args.p_key?.startsWith('ip:'), error: null }); // rede no teto
      return Promise.resolve({ data: null, error: null });
    });

    const res = await call('post', '/evaluations').send(evaluation());

    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(/esta rede/i);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalledWith('submit_evaluation_v2', expect.anything());
    // a vaga do aparelho, já consumida, é devolvida
    const released = mocks.rpc.mock.calls
      .filter(([fn]) => fn === 'release_daily_limit')
      .map(([, args]) => args);
    expect(released).toEqual([{ p_key: expect.stringMatching(/^d:/), p_day: todayInRuTimeZone() }]);
  });

  it('POST /evaluations dentro do limite consome primeiro a cota do aparelho (3) e depois a da rede (30), com o dia de hoje', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });

    const res = await call('post', '/evaluations').send(evaluation());

    expect(res.status).toBe(201);
    const [[deviceFn, deviceArgs], [ipFn, ipArgs]] = mocks.rpc.mock.calls;
    expect(deviceFn).toBe('check_and_increment_daily_limit');
    expect(deviceArgs.p_key).toMatch(/^d:/);
    expect(deviceArgs.p_day).toBe(todayInRuTimeZone());
    expect(deviceArgs.p_limit).toBe(3);
    expect(ipFn).toBe('check_and_increment_daily_limit');
    expect(ipArgs.p_key).toMatch(/^ip:/);
    expect(ipArgs.p_day).toBe(todayInRuTimeZone());
    expect(ipArgs.p_limit).toBe(30);
  });

  it('POST /evaluations com login consome a cota diária da CONTA ("u:"), não do aparelho', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'conta-1' } }, error: null });

    const res = await call('post', '/evaluations')
      .set('Authorization', 'Bearer token-valido')
      .send(evaluation());

    expect(res.status).toBe(201);
    const [[, deviceArgs]] = mocks.rpc.mock.calls;
    expect(deviceArgs.p_key).toMatch(/^u:/);
  });

  it('POST /evaluations com denúncia e imagem sobe no bucket privado e grava o caminho', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    const res = await call('post', '/evaluations').send(
      evaluation({
        comment: 'Barata perto do buffet',
        commentKind: 'denuncia',
        attachments: [{ data: `data:image/jpeg;base64,${JPEG_B64}` }],
      })
    );
    expect(res.status).toBe(201);

    expect(mocks.storageFrom).toHaveBeenCalledWith('evaluation-attachments');
    const [path, buffer, options] = mocks.upload.mock.calls[0];
    expect(path).toMatch(/^\d{4}-\d{2}\/[0-9a-f-]{36}\.jpg$/);
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(options).toMatchObject({ contentType: 'image/jpeg', upsert: false });

    const [fn, args] = mocks.rpc.mock.calls.find(([name]) => name === 'submit_evaluation_v2')!;
    expect(fn).toBe('submit_evaluation_v2');
    expect(args).toMatchObject({
      p_comment_kind: 'denuncia',
      p_attachments: [{ storage_path: path, content_type: 'image/jpeg', size_bytes: 7 }],
    });
  });

  it('se a gravação falhar depois do upload, apaga as imagens (sem arquivo órfão)', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    mocks.rpc.mockImplementation((fn: string) =>
      fn === 'check_and_increment_daily_limit'
        ? Promise.resolve({ data: true, error: null })
        : Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } })
    );
    const res = await call('post', '/evaluations').send(
      evaluation({ comment: 'Foto da mesa', attachments: [{ data: JPEG_B64 }] })
    );
    expect(res.status).toBe(409);
    expect(mocks.remove).toHaveBeenCalledWith([mocks.upload.mock.calls[0][0]]);
  });

  it('aceita corpo grande só em /evaluations (imagens); outras rotas seguem com 100 KB', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    const bigJpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.alloc(1024 * 1024),
    ]).toString('base64');
    const ok = await call('post', '/evaluations').send(
      evaluation({ comment: 'Foto grande', attachments: [{ data: bigJpeg }] })
    );
    expect(ok.status).toBe(201);

    const tooBig = await call('post', '/auth/login').send({ email: 'x'.repeat(200 * 1024) });
    expect(tooBig.status).toBe(413);
  });
});

describe('respostas sempre em JSON (o frontend lê `error` do corpo)', () => {
  it('rota inexistente devolve 404 em JSON', async () => {
    const res = await call('get', '/nao-existe');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Rota não encontrada' });
  });

  it('JSON malformado no body devolve 400 em JSON, não a página HTML do Express', async () => {
    const res = await call('post', '/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "x"');
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.error).toMatch(/JSON/);
  });

  it('corpo acima do limite devolve 413 em JSON', async () => {
    const res = await call('post', '/auth/login').send({ email: 'x'.repeat(200 * 1024) });
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: 'Corpo da requisição grande demais' });
  });

  it('GET /evaluations/report com `to` inválido devolve 400 (não lança ao derivar `from`)', async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'fulano@example.com' } },
      error: null,
    });
    mocks.single.mockResolvedValue({ data: { name: 'Fulano', role: 'admin' }, error: null });

    const res = await call('get', '/evaluations/report?to=abc').set(
      'Authorization',
      'Bearer token-valido'
    );
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/YYYY-MM-DD/);
  });
});

describe('POST /auth/refresh (RF12 — renovação da sessão)', () => {
  it('sem refreshToken devolve 400', async () => {
    const res = await call('post', '/auth/refresh').send({});
    expect(res.status).toBe(400);
  });

  it('com refreshToken devolve a sessão nova', async () => {
    const res = await call('post', '/auth/refresh').send({ refreshToken: 'refresh-abc' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ access_token: 'token-novo', refresh_token: 'refresh-novo' });
  });
});

// RF12 — contas só por convite: o cadastro público saiu
describe('sem cadastro público', () => {
  it('POST /auth/signup não existe mais (404)', async () => {
    const res = await call('post', '/auth/signup').send({
      email: 'alguem@example.com',
      password: 'senha-123',
      name: 'Alguém',
    });
    expect(res.status).toBe(404);
    expect(mocks.inviteUserByEmail).not.toHaveBeenCalled();
  });
});

// RNF Segurança — cabeçalhos de toda resposta da API
describe('cabeçalhos de segurança', () => {
  it('não anuncia o Express e proíbe cache, sniffing e moldura', async () => {
    const res = await call('get', '/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });

  it('vale também para erro e rota inexistente', async () => {
    const res = await call('get', '/nao-existe');
    expect(res.status).toBe(404);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

// RF12 — "Sair" encerra a sessão no Supabase, não só no navegador
describe('POST /auth/logout', () => {
  it('sem token devolve 401', async () => {
    const res = await call('post', '/auth/logout');
    expect(res.status).toBe(401);
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it('com token encerra só esta sessão e devolve 204', async () => {
    authenticateAs('usuario');
    const res = await call('post', '/auth/logout').set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(204);
    expect(mocks.signOut).toHaveBeenCalledWith('token-valido', 'local');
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

  it('POST /auth/change-password devolve 401', async () => {
    const res = await call('post', '/auth/change-password').send({
      currentPassword: 'antiga-123',
      newPassword: 'nova-senha-123',
    });
    expect(res.status).toBe(401);
    expect(mocks.updateUserById).not.toHaveBeenCalled();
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

  // RF12 — qualquer usuário logado troca a própria senha (não é rota admin)
  describe('POST /auth/change-password', () => {
    const body = { currentPassword: 'antiga-123', newPassword: 'nova-senha-123' };

    it('confere a senha atual com o e-mail da sessão e grava a nova', async () => {
      const res = await call('post', '/auth/change-password')
        .set('Authorization', 'Bearer token-valido')
        .send(body);

      expect(res.status).toBe(200);
      expect(mocks.signInWithPassword).toHaveBeenCalledWith({
        email: 'fulano@example.com',
        password: 'antiga-123',
      });
      expect(mocks.updateUserById).toHaveBeenCalledWith('user-1', { password: 'nova-senha-123' });
      // as outras sessões caem (outros aparelhos e a aberta pela conferência)
      expect(mocks.signOut).toHaveBeenCalledWith('token-valido', 'others');
    });

    it('senha atual errada devolve 400 sem gravar nada', async () => {
      mocks.signInWithPassword.mockResolvedValue({
        data: { session: null },
        error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' },
      });

      const res = await call('post', '/auth/change-password')
        .set('Authorization', 'Bearer token-valido')
        .send(body);

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/Senha atual/);
      expect(mocks.updateUserById).not.toHaveBeenCalled();
    });

    it.each([
      ['sem senha atual', { newPassword: 'nova-senha-123' }],
      ['nova senha curta', { currentPassword: 'antiga-123', newPassword: '1234567' }],
      ['nova igual à atual', { currentPassword: 'mesma-senha-1', newPassword: 'mesma-senha-1' }],
    ])('%s devolve 400 antes de falar com o Auth', async (_label, invalid) => {
      const res = await call('post', '/auth/change-password')
        .set('Authorization', 'Bearer token-valido')
        .send(invalid);

      expect(res.status).toBe(400);
      expect(mocks.signInWithPassword).not.toHaveBeenCalled();
    });

    it('Auth fora do ar devolve 503, não "senha incorreta"', async () => {
      mocks.signInWithPassword.mockResolvedValue({
        data: { session: null },
        error: { status: 502, name: 'AuthRetryableFetchError', message: 'fetch failed' },
      });

      const res = await call('post', '/auth/change-password')
        .set('Authorization', 'Bearer token-valido')
        .send(body);

      expect(res.status).toBe(503);
    });
  });
});

describe('usuário logado com papel "nutricionista" (RF12 — abas liberadas pelo admin)', () => {
  it('toda rota do painel tem a sua aba mapeada', () => {
    for (const route of adminRoutes) expect(permissionOf(route)).toBeDefined();
  });

  it.each(adminRoutes)('$method $path sem nenhuma aba liberada devolve 403', async (route) => {
    authenticateAs('nutricionista', []);
    const res = await send(route).set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(403);
  });

  const releasable = adminRoutes.filter((r) => permissionOf(r) !== 'admin');

  it.each(releasable)('$method $path passa com a aba certa', async (route) => {
    authenticateAs('nutricionista', [(permissionOf(route) as AdminPermission[])[0]]);
    const res = await send(route).set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(route.okStatus);
  });

  it.each(releasable)('$method $path devolve 403 só com as outras abas', async (route) => {
    const allowed = permissionOf(route) as AdminPermission[];
    authenticateAs(
      'nutricionista',
      ADMIN_PERMISSIONS.filter((p) => !allowed.includes(p))
    );
    const res = await send(route).set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(403);
  });

  it.each(adminRoutes.filter((r) => permissionOf(r) === 'admin'))(
    '$method $path continua só admin, mesmo com todas as abas',
    async (route) => {
      authenticateAs('nutricionista', [...ADMIN_PERMISSIONS]);
      const res = await send(route).set('Authorization', 'Bearer token-valido');
      expect(res.status).toBe(403);
    }
  );

  it('PATCH /auth/users/:id/permissions é só admin', async () => {
    authenticateAs('nutricionista', [...ADMIN_PERMISSIONS]);
    const res = await call('patch', '/auth/users/user-1/permissions')
      .set('Authorization', 'Bearer token-valido')
      .send({ permissions: [...ADMIN_PERMISSIONS] });
    expect(res.status).toBe(403);
  });

  it('PUT /questions/settings: meta do índice exige Dashboard, janela retroativa exige Perguntas', async () => {
    authenticateAs('nutricionista', ['dashboard']);
    const auth = (path: string) => call('put', path).set('Authorization', 'Bearer token-valido');

    expect((await auth('/questions/settings').send({ retroDays: 5 })).status).toBe(403);
    expect(
      (await auth('/questions/settings').send({ retroDays: 5, satisfactionTarget: 80 })).status
    ).toBe(403);
    expect((await auth('/questions/settings').send({ satisfactionTarget: 80 })).status).toBe(200);
  });

  it('GET /auth/me devolve as abas liberadas (só códigos conhecidos)', async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'fulano@example.com' } },
      error: null,
    });
    mocks.single.mockResolvedValue({
      data: { name: 'Fulana', role: 'nutricionista', permissions: ['cardapio', 'usuarios'] },
      error: null,
    });

    const res = await call('get', '/auth/me').set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: 'nutricionista', permissions: ['cardapio'] });
  });
});

describe('PATCH /auth/users/:id/permissions (admin libera abas para a nutricionista)', () => {
  const auth = () =>
    call('patch', '/auth/users/user-2/permissions').set('Authorization', 'Bearer token-valido');

  beforeEach(() => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'fulano@example.com' } },
      error: null,
    });
  });

  it('grava as abas de uma nutricionista', async () => {
    mocks.single
      .mockResolvedValueOnce({ data: { name: 'Fulano', role: 'admin' }, error: null })
      .mockResolvedValueOnce({ data: { role: 'nutricionista' }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: 'user-2',
          name: 'Ana',
          role: 'nutricionista',
          permissions: ['cardapio', 'avisos'],
        },
        error: null,
      });

    const res = await auth().send({ permissions: ['cardapio', 'avisos'] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 'user-2',
      email: 'fulano@example.com',
      name: 'Ana',
      role: 'nutricionista',
      // o mock do Auth devolve o usuário sem e-mail confirmado
      invitePending: true,
      permissions: ['cardapio', 'avisos'],
      isSuperAdmin: false,
    });
  });

  it('recusa quem não é nutricionista (409)', async () => {
    mocks.single
      .mockResolvedValueOnce({ data: { name: 'Fulano', role: 'admin' }, error: null })
      .mockResolvedValueOnce({ data: { role: 'usuario' }, error: null });

    const res = await auth().send({ permissions: ['cardapio'] });
    expect(res.status).toBe(409);
  });

  it.each([
    ['aba desconhecida', { permissions: ['usuarios'] }],
    ['repetida', { permissions: ['cardapio', 'cardapio'] }],
    ['não é lista', { permissions: 'cardapio' }],
    ['ausente', {}],
  ])('%s devolve 400', async (_label, body) => {
    authenticateAs('admin');
    const res = await auth().send(body);
    expect(res.status).toBe(400);
  });

  it('usuário comum devolve 403', async () => {
    authenticateAs('usuario');
    const res = await auth().send({ permissions: [] });
    expect(res.status).toBe(403);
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

  it('GET /evaluations devolve as imagens como URL assinada, nunca o caminho do bucket', async () => {
    mocks.list.mockReturnValue({
      data: [
        {
          id: 'e1',
          meal_date: '2026-09-10',
          meal: 'almoco',
          comment: 'Barata',
          comment_kind: 'denuncia',
          created_at: '2026-09-10T15:00:00Z',
          evaluation_answers: [],
          evaluation_attachments: [
            { id: 'a1', storage_path: '2026-09/x.jpg', content_type: 'image/jpeg' },
          ],
        },
      ],
      error: null,
    });
    mocks.createSignedUrls.mockResolvedValue({
      data: [{ path: '2026-09/x.jpg', signedUrl: 'https://assinada.example/x.jpg?token=1' }],
      error: null,
    });

    const res = await call('get', '/evaluations?commentKind=denuncia').set(
      'Authorization',
      'Bearer token-valido'
    );
    expect(res.status).toBe(200);
    expect(res.body.truncated).toBe(false);
    expect(res.body.items[0].attachments).toEqual([
      {
        id: 'a1',
        url: 'https://assinada.example/x.jpg?token=1',
        downloadUrl: 'https://assinada.example/x.jpg?token=1',
      },
    ]);
    expect(JSON.stringify(res.body)).not.toContain('storage_path');
    // uma URL pra exibir inline, outra com download forçado (Content-Disposition)
    expect(mocks.createSignedUrls).toHaveBeenCalledWith(['2026-09/x.jpg'], 3600);
    expect(mocks.createSignedUrls).toHaveBeenCalledWith(['2026-09/x.jpg'], 3600, {
      download: true,
    });
  });

  it('POST /notifications chega até a validação de input (400 sem mensagem)', async () => {
    const res = await call('post', '/notifications')
      .set('Authorization', 'Bearer token-valido')
      .send({ title: 'Só título' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/body/);
  });

  it('PATCH /auth/users/:id/role recusa alterar o próprio papel (400)', async () => {
    const res = await call('patch', '/auth/users/user-1/role')
      .set('Authorization', 'Bearer token-valido')
      .send({ role: 'usuario' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/próprio papel/);
  });

  it('POST /menu recusa sides/dessert que não sejam texto e data inexistente (400, não 500)', async () => {
    const base = { date: '2026-09-10', meal: 'almoco', mainDish: 'Arroz e feijão' };

    for (const body of [
      { ...base, sides: 42 },
      { ...base, dessert: { x: 1 } },
      { ...base, mainDish: 'x'.repeat(201) },
      { ...base, date: '2026-02-30' },
    ]) {
      const res = await call('post', '/menu')
        .set('Authorization', 'Bearer token-valido')
        .send(body);
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
    }

    const ok = await call('post', '/menu')
      .set('Authorization', 'Bearer token-valido')
      .send({ ...base, sides: '  Salada  ', dessert: '' });
    expect(ok.status).toBe(201);
  });

  // RF12 — sempre resta pelo menos um admin
  it('PATCH /auth/users/:id/role recusa rebaixar o único admin (409)', async () => {
    mocks.list.mockReturnValue({ data: [{ id: 'user-2' }], error: null });

    const res = await call('patch', '/auth/users/user-2/role')
      .set('Authorization', 'Bearer token-valido')
      .send({ role: 'usuario' });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/único admin/);
  });

  it('PATCH /auth/users/:id/role rebaixa quando sobra outro admin', async () => {
    mocks.list.mockReturnValue({ data: [{ id: 'user-1' }, { id: 'user-2' }], error: null });

    const res = await call('patch', '/auth/users/user-2/role')
      .set('Authorization', 'Bearer token-valido')
      .send({ role: 'usuario' });

    expect(res.status).toBe(200);
  });

  it('PATCH /auth/users/:id/role não conta admin convidado que ainda não aceitou (409)', async () => {
    // user-4 é admin no perfil, mas o convite está pendente: não entra no painel
    mocks.list.mockReturnValue({ data: [{ id: 'user-2' }, { id: 'user-4' }], error: null });

    const res = await call('patch', '/auth/users/user-2/role')
      .set('Authorization', 'Bearer token-valido')
      .send({ role: 'usuario' });

    expect(res.status).toBe(409);
  });

  // RF12 — contas só por convite
  describe('convites', () => {
    it('POST /auth/users/invite manda o convite e cria o perfil com o papel escolhido', async () => {
      const res = await call('post', '/auth/users/invite')
        .set('Authorization', 'Bearer token-valido')
        .send({ email: ' nova@example.com ', name: ' Nova Pessoa ', role: 'admin' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        id: 'user-3',
        name: 'Nova Pessoa',
        role: 'admin',
        invitePending: true,
      });
      expect(mocks.inviteUserByEmail).toHaveBeenCalledWith('nova@example.com', {
        redirectTo: expect.any(String),
        data: { name: 'Nova Pessoa' },
      });
    });

    it.each([
      ['e-mail inválido', { email: 'nao-e-email', name: 'Fulano', role: 'admin' }],
      ['nome vazio', { email: 'a@b.co', name: '   ', role: 'admin' }],
      ['papel inválido', { email: 'a@b.co', name: 'Fulano', role: 'dono' }],
      ['sem papel', { email: 'a@b.co', name: 'Fulano' }],
      ['campos de tipo errado', { email: { x: 1 }, name: 42, role: ['admin'] }],
    ])('POST /auth/users/invite com %s devolve 400', async (_label, body) => {
      const res = await call('post', '/auth/users/invite')
        .set('Authorization', 'Bearer token-valido')
        .send(body);
      expect(res.status).toBe(400);
      expect(mocks.inviteUserByEmail).not.toHaveBeenCalled();
    });

    it('e-mail de uma conta já ativa devolve 409', async () => {
      mocks.inviteUserByEmail.mockResolvedValue({
        data: { user: null },
        error: { status: 422, code: 'email_exists', message: 'already registered' },
      });

      const res = await call('post', '/auth/users/invite')
        .set('Authorization', 'Bearer token-valido')
        .send({ email: 'fulano@example.com', name: 'Fulano', role: 'admin' });

      expect(res.status).toBe(409);
    });

    it('DELETE /auth/users/:id/invite não apaga conta que já aceitou o convite (409)', async () => {
      mocks.getUserById.mockResolvedValue({
        data: {
          user: { email: 'beltrano@example.com', email_confirmed_at: '2026-09-01T00:00:00Z' },
        },
        error: null,
      });

      const res = await call('delete', '/auth/users/user-2/invite').set(
        'Authorization',
        'Bearer token-valido'
      );

      expect(res.status).toBe(409);
      expect(mocks.deleteUser).not.toHaveBeenCalled();
    });

    it('DELETE /auth/users/:id/invite apaga o convite pendente', async () => {
      const res = await call('delete', '/auth/users/user-3/invite').set(
        'Authorization',
        'Bearer token-valido'
      );

      expect(res.status).toBe(204);
      expect(mocks.deleteUser).toHaveBeenCalledWith('user-3');
    });
  });

  // RF01 — guarnição, saladas e sim/não de lácteos, glúten e origem animal
  it('POST /menu aceita garnish/salads/itemFlags válidos e barra itemFlags inválido', async () => {
    const base = { date: '2026-09-10', meal: 'almoco', mainDish: 'Strogonoff' };
    const auth = (body: object) =>
      call('post', '/menu').set('Authorization', 'Bearer token-valido').send(body);

    const ok = await auth({
      ...base,
      garnish: 'Macarrão ao pesto',
      salads: '2 opções',
      itemFlags: {
        main_dish: { lactose: true, gluten: false },
        garnish: { lactose: false, gluten: true, animal_origin: true },
      },
    });
    expect(ok.status).toBe(201);

    for (const itemFlags of [
      { main_dish: { lactose: 'sim', gluten: false } },
      { garnish: { lactose: false, gluten: true } },
      { dessert: { lactose: true, gluten: true } },
      'contém lácteos',
    ]) {
      const res = await auth({ ...base, itemFlags });
      expect(res.status, JSON.stringify(itemFlags)).toBe(400);
    }
  });

  it('PUT /menu/settings valida a lista de itens fixos e os textos', async () => {
    const auth = (body: object) =>
      call('put', '/menu/settings').set('Authorization', 'Bearer token-valido').send(body);

    for (const body of [
      { fixedItems: 'Arroz', nutritionist: '', notice: '' },
      { fixedItems: ['Arroz', ''], nutritionist: '', notice: '' },
      { fixedItems: ['Arroz'], nutritionist: 42, notice: '' },
      { fixedItems: ['Arroz'], nutritionist: '', notice: 'x'.repeat(301) },
    ]) {
      const res = await auth(body);
      expect(res.status, JSON.stringify(body).slice(0, 50)).toBe(400);
    }

    const ok = await auth({ fixedItems: [' Arroz '], nutritionist: null, notice: ' Aviso ' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ fixedItems: ['Arroz'], nutritionist: '', notice: 'Aviso' });
  });

  // RF01/RF02 — cadastro em lote (semana inteira)
  it('POST /menu/bulk valida cada item e recusa refeição repetida no lote', async () => {
    const item = { date: '2026-09-10', meal: 'almoco', mainDish: 'Arroz e feijão' };
    const auth = (body: object) =>
      call('post', '/menu/bulk').set('Authorization', 'Bearer token-valido').send(body);

    expect((await auth({ entries: [] })).status).toBe(400);
    expect((await auth({ entries: 'x' })).status).toBe(400);

    const invalidItem = await auth({ entries: [item, { ...item, meal: 'lanche' }] });
    expect(invalidItem.status).toBe(400);
    expect(invalidItem.body.error).toMatch(/entries\[1\]/);

    const repeated = await auth({ entries: [item, { ...item, mainDish: 'Outro prato' }] });
    expect(repeated.status).toBe(400);
    expect(repeated.body.error).toMatch(/repetida/);

    const tooMany = await auth({
      entries: Array.from({ length: 43 }, (_, i) => ({
        ...item,
        date: `2026-0${1 + (i % 9)}-${String(1 + Math.floor(i / 3)).padStart(2, '0')}`,
      })),
    });
    expect(tooMany.status).toBe(400);

    const ok = await auth({ entries: [item, { ...item, meal: 'jantar', sides: ' Salada ' }] });
    expect(ok.status).toBe(201);
  });

  // RF08 — resposta à denúncia
  describe('tratamento de denúncia', () => {
    const auth = (req: request.Test) => req.set('Authorization', 'Bearer token-valido');

    // linha da denúncia relida depois da RPC (select do TREATMENT_SELECT)
    const reportRow = {
      id: 'ev-1',
      comment_kind: 'denuncia',
      treatment_status: 'em_apuracao',
      treatment_note: 'Falamos com a equipe da cozinha.',
      treatment_updated_at: '2026-10-14T12:00:00Z',
      treatment_updated_by: { name: 'Fulano' },
      report_number: 42,
      report_priority: 'alta',
      report_category: 'higiene',
      report_assignee_id: '11111111-1111-4111-8111-111111111111',
      report_assignee: { name: 'Ana' },
      report_first_action_at: '2026-10-14T12:00:00Z',
      report_resolved_at: null,
    };

    it('PATCH /evaluations/:id/treatment manda as mudanças à RPC e devolve a denúncia relida', async () => {
      // 1ª chamada a single(): perfil do requireAuth; 2ª: a denúncia relida
      mocks.single
        .mockResolvedValueOnce({ data: { name: 'Fulano', role: 'admin' }, error: null })
        .mockResolvedValueOnce({ data: reportRow, error: null });

      const res = await auth(call('patch', '/evaluations/ev-1/treatment')).send({
        status: 'em_apuracao',
        priority: 'alta',
        category: 'higiene',
        assigneeId: '11111111-1111-4111-8111-111111111111',
        note: '  Falamos com a equipe da cozinha.  ',
      });

      expect(res.status).toBe(200);
      expect(mocks.rpc).toHaveBeenCalledWith('update_report', {
        p_evaluation_id: 'ev-1',
        p_actor_id: 'user-1',
        p_status: 'em_apuracao',
        p_priority: 'alta',
        p_set_category: true,
        p_category: 'higiene',
        p_set_assignee: true,
        p_assignee_id: '11111111-1111-4111-8111-111111111111',
        p_note: 'Falamos com a equipe da cozinha.',
      });
      expect(res.body).toEqual({
        status: 'em_apuracao',
        note: 'Falamos com a equipe da cozinha.',
        updatedAt: '2026-10-14T12:00:00Z',
        updatedByName: 'Fulano',
        number: 42,
        priority: 'alta',
        category: 'higiene',
        assignee: { id: '11111111-1111-4111-8111-111111111111', name: 'Ana' },
        firstActionAt: '2026-10-14T12:00:00Z',
        resolvedAt: null,
        publicResponse: null,
        publicResponseAt: null,
        onMural: false,
      });
    });

    it('campo ausente não mexe; null limpa categoria e responsável', async () => {
      mocks.single
        .mockResolvedValueOnce({ data: { name: 'Fulano', role: 'admin' }, error: null })
        .mockResolvedValueOnce({ data: reportRow, error: null });

      const res = await auth(call('patch', '/evaluations/ev-1/treatment')).send({
        category: null,
        assigneeId: null,
      });

      expect(res.status).toBe(200);
      expect(mocks.rpc).toHaveBeenCalledWith(
        'update_report',
        expect.objectContaining({
          p_status: null,
          p_priority: null,
          p_set_category: true,
          p_category: null,
          p_set_assignee: true,
          p_assignee_id: null,
          p_note: null,
        })
      );
    });

    it('só uma anotação também é uma atualização válida', async () => {
      mocks.single
        .mockResolvedValueOnce({ data: { name: 'Fulano', role: 'admin' }, error: null })
        .mockResolvedValueOnce({ data: reportRow, error: null });

      const res = await auth(call('patch', '/evaluations/ev-1/treatment')).send({
        note: 'Liguei para a empresa terceirizada.',
      });

      expect(res.status).toBe(200);
      expect(mocks.rpc).toHaveBeenCalledWith(
        'update_report',
        expect.objectContaining({ p_set_category: false, p_set_assignee: false })
      );
    });

    it.each([
      ['status inválido', { status: 'arquivada' }],
      ['nenhuma mudança', {}],
      ['só anotação em branco', { note: '   ' }],
      ['prioridade inválida', { priority: 'altissima' }],
      ['categoria inválida', { category: 'barulho' }],
      ['responsável que não é id', { assigneeId: 'ana' }],
      ['anotação longa demais', { status: 'resolvida', note: 'x'.repeat(1001) }],
      ['anotação que não é texto', { status: 'resolvida', note: 42 }],
    ])('%s devolve 400', async (_label, body) => {
      const res = await auth(call('patch', '/evaluations/ev-1/treatment')).send(body);
      expect(res.status).toBe(400);
      expect(mocks.rpc).not.toHaveBeenCalledWith('update_report', expect.anything());
    });

    it('avaliação que não é denúncia (ou não existe) devolve 404', async () => {
      mocks.rpc.mockResolvedValueOnce({
        data: null,
        error: { code: 'P0002', message: 'report_not_found' },
      });

      const res = await auth(call('patch', '/evaluations/ev-x/treatment')).send({
        status: 'resolvida',
      });
      expect(res.status).toBe(404);
    });

    it('responsável que não é admin devolve 400', async () => {
      mocks.rpc.mockResolvedValueOnce({
        data: null,
        error: { code: '22023', message: 'invalid_assignee' },
      });

      const res = await auth(call('patch', '/evaluations/ev-1/treatment')).send({
        assigneeId: '22222222-2222-4222-8222-222222222222',
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/responsável precisa ser/);
    });

    it('GET /evaluations/:id/report-events devolve a linha do tempo com o nome de quem agiu', async () => {
      mocks.list.mockReturnValue({
        data: [
          {
            id: 'evt-1',
            kind: 'situacao',
            from_value: 'recebida',
            to_value: 'em_apuracao',
            note: 'Verificando',
            created_at: '2026-10-14T12:00:00Z',
            actor: { name: 'Fulano' },
          },
          {
            id: 'evt-2',
            kind: 'responsavel',
            from_value: null,
            to_value: 'Ana',
            note: null,
            created_at: '2026-10-14T12:05:00Z',
            actor: null,
          },
        ],
        error: null,
      });

      const res = await auth(call('get', '/evaluations/ev-1/report-events'));
      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        {
          id: 'evt-1',
          kind: 'situacao',
          from: 'recebida',
          to: 'em_apuracao',
          note: 'Verificando',
          actorName: 'Fulano',
          createdAt: '2026-10-14T12:00:00Z',
        },
        {
          id: 'evt-2',
          kind: 'responsavel',
          from: null,
          to: 'Ana',
          note: null,
          actorName: null,
          createdAt: '2026-10-14T12:05:00Z',
        },
      ]);
    });

    it('GET /evaluations devolve o tratamento das denúncias (sem situação gravada = recebida)', async () => {
      mocks.list.mockReturnValue({
        data: [
          {
            id: 'e1',
            meal_date: '2026-09-10',
            meal: 'almoco',
            comment: 'Barata',
            comment_kind: 'denuncia',
            created_at: '2026-09-10T15:00:00Z',
            treatment_status: null,
            treatment_note: null,
            treatment_updated_at: null,
            treatment_updated_by: null,
            evaluation_answers: [],
            evaluation_attachments: [],
          },
          {
            id: 'e2',
            meal_date: '2026-09-10',
            meal: 'almoco',
            comment: 'Muito bom',
            comment_kind: 'comentario',
            created_at: '2026-09-10T15:00:00Z',
            treatment_status: null,
            evaluation_answers: [],
            evaluation_attachments: [],
          },
        ],
        error: null,
      });

      const res = await auth(call('get', '/evaluations'));
      expect(res.status).toBe(200);
      expect(res.body.items[0].treatment).toEqual({
        status: 'recebida',
        note: null,
        updatedAt: null,
        updatedByName: null,
        number: null,
        priority: 'media',
        category: null,
        assignee: null,
        firstActionAt: null,
        resolvedAt: null,
        publicResponse: null,
        publicResponseAt: null,
        onMural: false,
      });
      expect(res.body.items[1].treatment).toBeNull();
      // o HMAC do código de acompanhamento nunca sai para o painel
      expect(JSON.stringify(res.body)).not.toContain('tracking');
      expect(JSON.stringify(res.body)).not.toContain('treatment_status');
      expect(JSON.stringify(res.body)).not.toContain('report_assignee');
    });

    it('GET /evaluations recusa treatmentStatus inválido (400)', async () => {
      const res = await auth(call('get', '/evaluations?treatmentStatus=arquivada'));
      expect(res.status).toBe(400);
    });
  });

  it('PATCH /auth/users/:id/role chega até a validação de input (400 com role inválido)', async () => {
    const res = await call('patch', '/auth/users/user-2/role')
      .set('Authorization', 'Bearer token-valido')
      .send({ role: 'superadmin' });
    expect(res.status).toBe(400);
  });
});

describe('log do painel (RF12 — aba Logs do super admin)', () => {
  const auth = (path: string) => call('get', path).set('Authorization', 'Bearer token-valido');
  const auditInserts = () =>
    mocks.insert.mock.calls.filter(([table]) => table === 'admin_audit_log');

  it('GET /audit-log sem token devolve 401', async () => {
    expect((await call('get', '/audit-log')).status).toBe(401);
  });

  it.each([
    ['usuario', [] as AdminPermission[]],
    ['nutricionista', [...ADMIN_PERMISSIONS]],
    ['admin', [] as AdminPermission[]],
  ] as const)('GET /audit-log com %s (sem super admin) devolve 403', async (role, permissions) => {
    authenticateAs(role, permissions);
    expect((await auth('/audit-log')).status).toBe(403);
  });

  it('marcação de super admin em quem não é admin não vale (403)', async () => {
    authenticateAs('nutricionista', [...ADMIN_PERMISSIONS], true);
    expect((await auth('/audit-log')).status).toBe(403);
  });

  it('GET /auth/me diz se é super admin (o painel mostra a aba Logs)', async () => {
    authenticateAs('admin', [], true);
    const res = await auth('/auth/me');
    expect(res.body).toMatchObject({ role: 'admin', isSuperAdmin: true });
  });

  it('super admin lê o log, mais recentes primeiro, com o nome de quem fez', async () => {
    authenticateAs('admin', [], true);
    mocks.list.mockReturnValue({
      data: [
        {
          id: 9,
          created_at: '2026-10-30T12:00:00Z',
          action: 'cardapio_salvo',
          actor_id: 'user-2',
          actor_name: 'Nome antigo',
          target_id: null,
          details: { body: { mainDish: 'Feijoada' } },
          actor: { name: 'Beltrana' },
        },
        {
          id: 7,
          created_at: '2026-10-29T12:00:00Z',
          action: 'aviso_removido',
          actor_id: null,
          actor_name: 'Conta apagada',
          target_id: null,
          details: null,
          actor: null,
        },
      ],
      error: null,
    });

    const res = await auth('/audit-log?limit=1');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      entries: [
        {
          id: 9,
          createdAt: '2026-10-30T12:00:00Z',
          action: 'cardapio_salvo',
          actorId: 'user-2',
          actorName: 'Beltrana',
          targetId: null,
          details: { body: { mainDish: 'Feijoada' } },
        },
      ],
      // veio uma a mais que o limite: tem próxima página
      nextBefore: 9,
    });
  });

  it.each([
    '/audit-log?from=ontem',
    '/audit-log?from=2026-10-31&to=2026-10-01',
    '/audit-log?actions=apagou_tudo',
    '/audit-log?actorId=fulano',
    '/audit-log?before=-1',
    '/audit-log?limit=500',
  ])('GET %s devolve 400', async (path) => {
    authenticateAs('admin', [], true);
    expect((await auth(path)).status).toBe(400);
  });

  const writes = adminRoutes.filter(
    (r) => (r.method !== 'get' || r.path === '/evaluations/export') && !r.path.startsWith('/auth/')
  );

  it.each(writes)('$method $path grava quem fez no log', async (route) => {
    authenticateAs('admin');
    const res = await send(route).set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(route.okStatus);
    expect(auditInserts()).toEqual([
      [
        'admin_audit_log',
        expect.objectContaining({
          actor_id: 'user-1',
          actor_name: 'Fulano',
          action: expect.any(String),
        }),
      ],
    ]);
  });

  it('ação recusada (403) não entra no log', async () => {
    authenticateAs('nutricionista', []);
    const res = await call('delete', '/menu/entrada-1').set('Authorization', 'Bearer token-valido');
    expect(res.status).toBe(403);
    expect(auditInserts()).toEqual([]);
  });

  it('rebaixar um super admin pelo painel devolve 409 (só sai por SQL)', async () => {
    authenticateAs('admin');
    mocks.list.mockReturnValue({ data: [{ id: 'user-1' }, { id: 'user-2' }], error: null });
    mocks.single
      .mockResolvedValueOnce({
        data: { name: 'Fulano', role: 'admin', permissions: [] },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: { code: '23514', message: 'check' } });

    const res = await call('patch', '/auth/users/user-2/role')
      .set('Authorization', 'Bearer token-valido')
      .send({ role: 'usuario' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/super admin/);
  });
});

describe('acompanhamento da denúncia pelo código (RF08, RF14)', () => {
  const CODE = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

  it('denúncia enviada devolve um código e grava só o HMAC dele', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    const res = await call('post', '/evaluations').send(
      evaluation({ comment: 'Cabelo na comida do almoço.', commentKind: 'denuncia' })
    );
    expect(res.status).toBe(201);
    expect(res.body.trackingCode).toMatch(CODE);

    const writes = mocks.update.mock.calls.filter(([table]) => table === 'evaluations');
    expect(writes).toHaveLength(1);
    const hash = (writes[0][1] as { report_tracking_hash: string }).report_tracking_hash;
    expect(hash).toBeTruthy();
    expect(hash).not.toContain(res.body.trackingCode.replace(/-/g, ''));
  });

  it('avaliação sem denúncia não gera código', async () => {
    mocks.list.mockReturnValue({ data: [comida], error: null });
    const res = await call('post', '/evaluations').send(evaluation());
    expect(res.status).toBe(201);
    expect(res.body.trackingCode).toBeUndefined();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('GET /evaluations/track/:code mostra situação, datas e resposta — nada interno', async () => {
    mocks.single.mockResolvedValueOnce({
      data: {
        id: 'ev-1',
        created_at: '2026-10-20T15:00:00Z',
        treatment_status: 'resolvida',
        report_number: 42,
        report_category: 'higiene',
        report_resolved_at: '2026-10-22T13:00:00Z',
        report_public_response: 'Reforçamos o uso de touca na cozinha.',
        report_public_response_at: '2026-10-22T13:05:00Z',
      },
      error: null,
    });
    mocks.list.mockReturnValueOnce({
      data: [
        { to_value: 'em_apuracao', created_at: '2026-10-21T12:00:00Z' },
        { to_value: 'resolvida', created_at: '2026-10-22T13:00:00Z' },
      ],
      error: null,
    });

    // traço, minúsculas e O no lugar de 0 também valem
    const res = await call('get', '/evaluations/track/k7q2-mx9p-4tOb');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      protocol: 'DEN-0042',
      status: 'resolvida',
      category: 'Higiene e limpeza',
      receivedOn: '2026-10-20',
      resolvedOn: '2026-10-22',
      response: { text: 'Reforçamos o uso de touca na cozinha.', on: '2026-10-22' },
      updates: [
        { status: 'em_apuracao', on: '2026-10-21' },
        { status: 'resolvida', on: '2026-10-22' },
      ],
    });
  });

  it.each(['abc', 'K7Q2-MX9P-4T0', 'U7Q2-MX9P-4T0B'])(
    'código mal formado (%s) responde 404, igual a inexistente',
    async (code) => {
      const res = await call('get', `/evaluations/track/${code}`);
      expect(res.status).toBe(404);
      expect(mocks.single).not.toHaveBeenCalled();
    }
  );

  it('código que não existe responde 404', async () => {
    mocks.single.mockResolvedValueOnce({ data: null, error: null });
    const res = await call('get', '/evaluations/track/K7Q2-MX9P-4T0B');
    expect(res.status).toBe(404);
  });

  it('GET /evaluations/improvements devolve só categoria e resposta', async () => {
    mocks.list.mockReturnValueOnce({
      data: [
        {
          report_category: 'estrutura',
          report_public_response: 'Trocamos o balcão térmico.',
          report_resolved_at: '2026-10-25T12:00:00Z',
        },
      ],
      error: null,
    });
    const res = await call('get', '/evaluations/improvements');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        category: 'Estrutura e equipamentos',
        response: 'Trocamos o balcão térmico.',
        resolvedOn: '2026-10-25',
      },
    ]);
  });
});

describe('PATCH /evaluations/:id/public-response (resposta pública e mural, RF08)', () => {
  const ID = '22222222-2222-4222-8222-222222222222';
  const patch = (body: object) =>
    call('patch', `/evaluations/${ID}/public-response`)
      .set('Authorization', 'Bearer token-valido')
      .send(body);

  it('sem token devolve 401; sem a aba Denúncias, 403', async () => {
    expect((await call('patch', `/evaluations/${ID}/public-response`)).status).toBe(401);
    authenticateAs('nutricionista', ['cardapio']);
    expect((await patch({ response: 'Ok' })).status).toBe(403);
  });

  it('grava a resposta e publica no mural uma denúncia resolvida', async () => {
    authenticateAs('admin');
    mocks.single
      .mockResolvedValueOnce({
        data: { name: 'Fulano', role: 'admin', permissions: [] },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          comment_kind: 'denuncia',
          treatment_status: 'resolvida',
          report_public_response: null,
          report_public_response_at: null,
        },
        error: null,
      });

    const res = await patch({ response: '  Trocamos o balcão térmico.  ', mural: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ publicResponse: 'Trocamos o balcão térmico.', onMural: true });
    expect(mocks.update).toHaveBeenCalledWith(
      'evaluations',
      expect.objectContaining({
        report_public_response: 'Trocamos o balcão térmico.',
        report_on_mural: true,
      })
    );
  });

  it('mural com denúncia ainda aberta devolve 409', async () => {
    authenticateAs('admin');
    mocks.single
      .mockResolvedValueOnce({
        data: { name: 'Fulano', role: 'admin', permissions: [] },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { comment_kind: 'denuncia', treatment_status: 'em_apuracao' },
        error: null,
      });
    const res = await patch({ response: 'Estamos apurando.', mural: true });
    expect(res.status).toBe(409);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each([
    [{ response: 'x'.repeat(601) }],
    [{ response: 123 }],
    [{ response: 'Ok', mural: 'sim' }],
    [{ response: '', mural: true }],
  ])('body inválido %o devolve 400', async (body) => {
    authenticateAs('admin');
    expect((await patch(body)).status).toBe(400);
  });
});

describe('PUT /production (refeições servidas e resto-ingesta)', () => {
  const put = (entries: unknown) =>
    call('put', '/production').set('Authorization', 'Bearer token-valido').send({ entries });

  beforeEach(() => authenticateAs('admin'));

  it('grava a semana e apaga a refeição com todos os campos vazios', async () => {
    const res = await put([
      {
        date: '2026-10-27',
        meal: 'almoco',
        servedCount: 480,
        distributedKg: 210.456,
        leftoverKg: 18,
      },
      { date: '2026-10-27', meal: 'jantar', servedCount: null, distributedKg: '' },
    ]);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        date: '2026-10-27',
        meal: 'almoco',
        servedCount: 480,
        distributedKg: 210.46,
        leftoverKg: 18,
        surplusKg: null,
      },
    ]);
  });

  it.each([
    [[{ date: '2026-10-27', meal: 'almoco', servedCount: 4.5 }], /inteiro/],
    [[{ date: '2026-10-27', meal: 'almoco', servedCount: -1 }], /inteiro/],
    [[{ date: '2026-10-27', meal: 'almoco', distributedKg: 0 }], /distribuído/],
    [[{ date: '2026-10-27', meal: 'almoco', leftoverKg: '10' }], /resto/],
    [
      [{ date: '2026-10-27', meal: 'almoco', distributedKg: 10, leftoverKg: 20 }],
      /não pode passar/,
    ],
    [[{ date: '27/10/2026', meal: 'almoco' }], /date/],
    [[{ date: '2026-10-27', meal: 'ceia' }], /meal/],
    [
      [
        { date: '2026-10-27', meal: 'almoco' },
        { date: '2026-10-27', meal: 'almoco' },
      ],
      /repetida/,
    ],
    [[], /entries/],
  ])('recusa %j', async (entries, message) => {
    const res = await put(entries);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
  });

  it('GET /production exige período válido', async () => {
    const res = await call('get', '/production?from=2026-11-01&to=2026-10-01').set(
      'Authorization',
      'Bearer token-valido'
    );
    expect(res.status).toBe(400);
  });
});

describe('temas dos comentários (RF08, RF09 — regras locais)', () => {
  const THEMES = [
    { id: 't-temp', label: 'Temperatura', keywords: ['fria', 'frio'], position: 10, active: true },
    { id: 't-fila', label: 'Fila e espera', keywords: ['fila'], position: 20, active: true },
    { id: 't-off', label: 'Desligado', keywords: ['comida'], position: 30, active: false },
  ];
  const neg = (negative: boolean) => [{ answer_options: { negative } }];

  function mockComments() {
    mocks.list
      .mockReturnValueOnce({ data: THEMES, error: null })
      // período atual
      .mockReturnValueOnce({
        data: [
          {
            comment: 'Comida FRIA de novo',
            comment_kind: 'comentario',
            evaluation_answers: neg(true),
          },
          {
            comment: 'Arroz frio e fila longa',
            comment_kind: 'denuncia',
            evaluation_answers: neg(false),
          },
          {
            comment: 'Tudo certo hoje',
            comment_kind: 'comentario',
            evaluation_answers: neg(false),
          },
        ],
        error: null,
      })
      // período anterior
      .mockReturnValueOnce({
        data: [{ comment: 'fila', comment_kind: 'comentario', evaluation_answers: [] }],
        error: null,
      });
  }

  it('conta os temas do período, com o anterior e o "tom" tirado da avaliação', async () => {
    authenticateAs('admin');
    mockComments();
    const res = await call('get', '/comment-themes/report?from=2026-10-01&to=2026-10-31').set(
      'Authorization',
      'Bearer token-valido'
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      from: '2026-10-01',
      to: '2026-10-31',
      previous: { from: '2026-08-31', to: '2026-09-30' },
      comments: 3,
      classified: 2,
      withProblem: 2,
      truncated: false,
    });
    expect(res.body.themes).toEqual([
      {
        id: 't-temp',
        label: 'Temperatura',
        count: 2,
        previous: 0,
        withProblem: 2,
        examples: ['Comida FRIA de novo', 'Arroz frio e fila longa'],
      },
      {
        id: 't-fila',
        label: 'Fila e espera',
        count: 1,
        previous: 1,
        withProblem: 1,
        examples: ['Arroz frio e fila longa'],
      },
    ]);
  });

  it('só com a aba Dashboard, vê as contagens mas não os trechos dos comentários', async () => {
    authenticateAs('nutricionista', ['dashboard']);
    mockComments();
    const res = await call('get', '/comment-themes/report?from=2026-10-01&to=2026-10-31').set(
      'Authorization',
      'Bearer token-valido'
    );
    expect(res.status).toBe(200);
    expect(res.body.themes[0].count).toBe(2);
    expect(res.body.themes.every((t: { examples: string[] }) => t.examples.length === 0)).toBe(
      true
    );
  });

  it.each([
    [{ label: 'x', keywords: ['suco'] }, /label/],
    [{ label: 'Bebidas', keywords: [] }, /keywords/],
    [{ label: 'Bebidas', keywords: ['a'] }, /keywords/],
    [{ label: 'Bebidas', keywords: 'suco' }, /keywords/],
  ])('POST /comment-themes recusa %j', async (body, message) => {
    authenticateAs('admin');
    const res = await call('post', '/comment-themes')
      .set('Authorization', 'Bearer token-valido')
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
  });

  it('POST /comment-themes normaliza as palavras (sem acento, sem repetir)', async () => {
    authenticateAs('admin');
    mocks.list.mockReturnValueOnce({ data: THEMES, error: null });
    await call('post', '/comment-themes')
      .set('Authorization', 'Bearer token-valido')
      .send({ label: '  Bebidas ', keywords: ['Café', 'cafe', ' SUCO '] });
    expect(mocks.insert).toHaveBeenCalledWith('comment_themes', {
      label: 'Bebidas',
      keywords: ['cafe', 'suco'],
      position: 40,
    });
  });
});

// RF05 — o indicador da pergunta vem da lista (sql/028), não de texto livre.
describe('indicadores das perguntas', () => {
  beforeEach(() => vi.clearAllMocks());

  const QUESTION = {
    code: 'sobremesa',
    prompt: 'Como estava a sobremesa?',
    answerTypeId: '11111111-1111-4111-8111-111111111111',
  };

  it.each([
    ['post', '/questions', { ...QUESTION, dimension: 'Sobremesa' }, /indicatorId/],
    ['post', '/questions', QUESTION, /indicatorId/],
    ['post', '/questions', { ...QUESTION, indicatorId: 'nao-e-uuid' }, /indicatorId/],
    ['patch', '/questions/q-1', { dimension: 'Sobremesa' }, /indicatorId/],
    ['patch', '/questions/q-1', { indicatorId: 42 }, /indicatorId/],
    ['post', '/questions/indicators', { name: '   ' }, /name/],
    ['post', '/questions/indicators', { name: 'x'.repeat(61) }, /name/],
    ['patch', '/questions/indicators/i-1', {}, /Nada para alterar/],
    ['patch', '/questions/indicators/i-1', { active: 'sim' }, /active/],
  ] as const)('%s %s recusa %j', async (method, path, body, message) => {
    authenticateAs('admin');
    const res = await call(method, path).set('Authorization', 'Bearer token-valido').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
  });

  it('POST /questions grava o indicator_id (o nome vem do banco)', async () => {
    authenticateAs('admin');
    await call('post', '/questions')
      .set('Authorization', 'Bearer token-valido')
      .send({ ...QUESTION, indicatorId: '22222222-2222-4222-8222-222222222222' });
    expect(mocks.insert).toHaveBeenCalledWith(
      'questions',
      expect.objectContaining({ indicator_id: '22222222-2222-4222-8222-222222222222' })
    );
    expect(mocks.insert.mock.calls.find(([t]) => t === 'questions')?.[1]).not.toHaveProperty(
      'dimension'
    );
  });

  it('POST /questions/indicators junta espaços e põe o novo no fim da lista', async () => {
    authenticateAs('admin');
    mocks.list.mockReturnValueOnce({
      data: [{ id: 'i-1', name: 'Comida', position: 10, active: true }],
      error: null,
    });
    await call('post', '/questions/indicators')
      .set('Authorization', 'Bearer token-valido')
      .send({ name: '  Limpeza   das mesas ' });
    expect(mocks.insert).toHaveBeenCalledWith('question_indicators', {
      name: 'Limpeza das mesas',
      position: 20,
    });
  });
});

describe('catálogo de pratos (RF01/RF02, sql/029)', () => {
  it.each([
    [{ name: 'Frango xadrez' }, /category/],
    [{ category: 'bebida', name: 'Suco' }, /category/],
    [{ category: 'carne', name: 'x' }, /name/],
    [{ category: 'carne', name: 42 }, /name/],
    [{ category: 'fixo', name: 'a'.repeat(61) }, /name deve ter de 2 a 60/],
    [{ category: 'carne', name: 'Frango xadrez', lactose: 'sim' }, /lactose/],
  ])('POST /dishes recusa %j', async (body, message) => {
    authenticateAs('admin');
    const res = await call('post', '/dishes')
      .set('Authorization', 'Bearer token-valido')
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
    expect(mocks.insert).not.toHaveBeenCalledWith('dishes', expect.anything());
  });

  it('POST /dishes apara o nome e grava as marcações no formato da tabela', async () => {
    authenticateAs('admin');
    const res = await call('post', '/dishes')
      .set('Authorization', 'Bearer token-valido')
      .send({ category: 'guarnicao', name: '  Farofa   c/ banana ', animalOrigin: true });
    expect(res.status).toBe(201);
    expect(mocks.insert).toHaveBeenCalledWith('dishes', {
      category: 'guarnicao',
      name: 'Farofa c/ banana',
      animal_origin: true,
    });
  });

  // leituras na ordem: perfil do requireAuth, insert recusado pelo unique,
  // o prato que já existe (e, se reativar, o update)
  function mockDuplicate(existing: Record<string, unknown>) {
    authenticateAs('admin');
    mocks.single
      .mockResolvedValueOnce({
        data: { name: 'Fulano', role: 'admin', permissions: [], is_super_admin: false },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: { code: '23505' } })
      .mockResolvedValueOnce({ data: existing, error: null })
      .mockResolvedValueOnce({ data: { ...existing, active: true }, error: null });
  }

  it('POST /dishes devolve 409 quando o prato já está ativo na lista', async () => {
    mockDuplicate({ id: 'prato-1', category: 'carne', name: 'Frango xadrez', active: true });
    const res = await call('post', '/dishes')
      .set('Authorization', 'Bearer token-valido')
      .send({ category: 'carne', name: 'Frango xadrez' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/já está na lista/);
    expect(mocks.update).not.toHaveBeenCalledWith('dishes', expect.anything());
  });

  it('POST /dishes de um prato desativado o traz de volta, com as marcações novas', async () => {
    mockDuplicate({ id: 'prato-1', category: 'carne', name: 'FRANGO XADREZ', active: false });
    const res = await call('post', '/dishes')
      .set('Authorization', 'Bearer token-valido')
      .send({ category: 'carne', name: 'Frango xadrez', gluten: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 'prato-1', active: true });
    expect(mocks.update).toHaveBeenCalledWith(
      'dishes',
      expect.objectContaining({ name: 'Frango xadrez', gluten: true, active: true })
    );
  });

  it('GET /dishes traz quantas vezes cada prato saiu no cardápio (sql/030)', async () => {
    authenticateAs('nutricionista', ['cardapio']);
    const row = (id: string, category: string, name: string, name_key: string) => ({
      id,
      category,
      name,
      name_key,
      lactose: false,
      gluten: false,
      animal_origin: false,
      active: true,
      updated_at: '2026-11-04T12:00:00Z',
    });
    mocks.list.mockReturnValueOnce({
      data: [
        row('p-1', 'carne', 'Frango xadrez', 'frango xadrez'),
        row('p-2', 'carne', 'Toscana assada', 'toscana assada'),
        row('p-3', 'fixo', 'Feijão', 'feijao'),
      ],
      error: null,
    });
    mocks.rpc.mockImplementation((fn: string) =>
      Promise.resolve(
        fn === 'dish_usage'
          ? {
              data: [
                { dish_category: 'carne', dish_key: 'frango xadrez', uses: 12 },
                // mesma chave em outra seção não conta para a carne
                { dish_category: 'guarnicao', dish_key: 'toscana assada', uses: 9 },
                { dish_category: 'fixo', dish_key: 'feijao', uses: 168 },
              ],
              error: null,
            }
          : { data: null, error: null }
      )
    );

    const res = await call('get', '/dishes').set('Authorization', 'Bearer token-valido');

    expect(res.status).toBe(200);
    expect(res.body.map((d: { id: string; uses: number }) => [d.id, d.uses])).toEqual([
      ['p-1', 12],
      ['p-2', 0],
      ['p-3', 168],
    ]);
    expect(res.body[0]).not.toHaveProperty('name_key');
  });

  it('GET /dishes sai mesmo se a contagem de uso falhar (todos com 0)', async () => {
    authenticateAs('admin');
    mocks.list.mockReturnValueOnce({
      data: [{ id: 'p-1', category: 'carne', name: 'Frango xadrez', name_key: 'frango xadrez' }],
      error: null,
    });
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'function does not exist' } });

    const res = await call('get', '/dishes').set('Authorization', 'Bearer token-valido');

    expect(res.status).toBe(200);
    expect(res.body[0].uses).toBe(0);
  });

  it('PATCH /dishes/:id exige algo para alterar', async () => {
    authenticateAs('admin');
    const res = await call('patch', '/dishes/prato-1')
      .set('Authorization', 'Bearer token-valido')
      .send({});
    expect(res.status).toBe(400);
  });

  it('salvar o cardápio cadastra no catálogo os pratos novos, sem sobrescrever os que existem', async () => {
    authenticateAs('nutricionista', ['cardapio']);
    const entry = {
      date: '2026-11-09',
      meal: 'almoco',
      mainDish: 'Frango  xadrez',
      garnish: 'Polenta tradicional',
      salads: '2 opções',
      itemFlags: {
        main_dish: { lactose: false, gluten: true },
        garnish: { lactose: false, gluten: false, animal_origin: false },
      },
      fixedItems: ['Arroz branco', 'Feijão preto'],
    };
    const res = await call('post', '/menu/bulk')
      .set('Authorization', 'Bearer token-valido')
      // almoço + jantar igual: o mesmo prato duas vezes vira uma linha só
      .send({ entries: [entry, { ...entry, meal: 'jantar' }] });
    expect(res.status).toBe(201);

    const call_ = mocks.upsert.mock.calls.find(([table]) => table === 'dishes');
    expect(call_?.[2]).toEqual({ onConflict: 'category,name_key', ignoreDuplicates: true });
    expect(call_?.[1]).toEqual([
      {
        category: 'carne',
        name: 'Frango xadrez',
        lactose: false,
        gluten: true,
        animal_origin: false,
      },
      {
        category: 'guarnicao',
        name: 'Polenta tradicional',
        lactose: false,
        gluten: false,
        animal_origin: false,
      },
      { category: 'salada', name: '2 opções', lactose: false, gluten: false, animal_origin: false },
      {
        category: 'fixo',
        name: 'Arroz branco',
        lactose: false,
        gluten: false,
        animal_origin: false,
      },
      {
        category: 'fixo',
        name: 'Feijão preto',
        lactose: false,
        gluten: false,
        animal_origin: false,
      },
    ]);
  });
});

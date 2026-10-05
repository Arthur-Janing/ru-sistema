import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../index';

// POST /evaluations/attachments/cleanup (RF08/LGPD — fotos com mais de 90
// dias). Fica em arquivo próprio porque precisa de ATTACHMENTS_CLEANUP_SECRET
// definido ANTES de importar o app — cada arquivo de teste do vitest carrega
// o módulo do zero, então não vaza para authorization.test.ts/rateLimit.test.ts.

const SECRET = 'segredo-de-teste-para-o-job-de-limpeza';

const mocks = vi.hoisted(() => {
  process.env.VERCEL = '1';
  process.env.ATTACHMENTS_CLEANUP_SECRET = 'segredo-de-teste-para-o-job-de-limpeza';
  return { list: vi.fn(), remove: vi.fn(), deleteIn: vi.fn() };
});

vi.mock('../lib/supabase', () => {
  function makeBuilder() {
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'lt', 'limit']) {
      builder[method] = () => builder;
    }
    builder.delete = () => ({ in: mocks.deleteIn });
    builder.then = (resolve: (v: unknown) => unknown) => resolve(mocks.list());
    return builder;
  }

  return {
    supabase: {
      from: () => makeBuilder(),
      storage: { from: () => ({ remove: mocks.remove }) },
      auth: { getUser: async () => ({ data: {}, error: null }) },
    },
    createUserAuthClient: () => ({ auth: {} }),
  };
});

beforeEach(() => {
  mocks.list.mockReset().mockReturnValue({ data: [], error: null });
  mocks.remove.mockReset().mockResolvedValue({ data: [], error: null });
  mocks.deleteIn.mockReset().mockResolvedValue({ data: [], error: null });
});

describe('POST /evaluations/attachments/cleanup', () => {
  it('sem Authorization, devolve 401 e não chama o Supabase', async () => {
    const res = await request(app).post('/evaluations/attachments/cleanup');
    expect(res.status).toBe(401);
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it('com o segredo errado, devolve 401', async () => {
    const res = await request(app)
      .post('/evaluations/attachments/cleanup')
      .set('Authorization', 'Bearer segredo-errado');
    expect(res.status).toBe(401);
  });

  it('com o segredo certo, roda a limpeza e devolve quantos anexos foram removidos', async () => {
    mocks.list.mockReturnValue({
      data: [{ id: 'a1', storage_path: '2026-01/x.jpg' }],
      error: null,
    });

    const res = await request(app)
      .post('/evaluations/attachments/cleanup')
      .set('Authorization', `Bearer ${SECRET}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ removed: 1 });
    expect(mocks.remove).toHaveBeenCalledWith(['2026-01/x.jpg']);
  });
});

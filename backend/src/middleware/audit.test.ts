import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { audit } from './audit';

const mocks = vi.hoisted(() => ({ recordAudit: vi.fn() }));
vi.mock('../services/audit.service', () => ({ recordAudit: mocks.recordAudit }));

const ID = '11111111-1111-4111-8111-111111111111';
const CREATED = '22222222-2222-4222-8222-222222222222';

// requireAuth de mentira: o middleware só precisa de req.user
function loggedIn(req: Request, _res: Response, next: NextFunction) {
  req.user = {
    id: 'admin-1',
    email: 'admin@example.com',
    name: 'Ana Admin',
    role: 'admin',
    permissions: [],
    isSuperAdmin: false,
  };
  next();
}

function appWith(status: number, body?: unknown) {
  const app = express();
  app.use(express.json());
  app.all('/coisas{/:id}', loggedIn, audit('cardapio_salvo'), (_req, res) => {
    if (body === undefined) return res.status(status).send();
    return res.status(status).json(body);
  });
  return app;
}

beforeEach(() => {
  mocks.recordAudit.mockReset();
  mocks.recordAudit.mockResolvedValue(undefined);
});

describe('audit()', () => {
  it('registra quem, a ação, o alvo da URL e o body quando dá certo', async () => {
    const res = await request(appWith(200, { ok: true }))
      .patch(`/coisas/${ID}`)
      .send({ mainDish: 'Feijoada' });

    expect(res.status).toBe(200);
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      'admin-1',
      'cardapio_salvo',
      ID,
      { params: { id: ID }, body: { mainDish: 'Feijoada' } },
      'Ana Admin'
    );
  });

  it('sem id na URL, o alvo é o id criado que voltou na resposta', async () => {
    await request(appWith(201, { id: CREATED }))
      .post('/coisas')
      .send({ x: 1 });
    expect(mocks.recordAudit.mock.calls[0][2]).toBe(CREATED);
  });

  it('criado dentro do alvo da URL fica em details.createdId', async () => {
    await request(appWith(201, { id: CREATED }))
      .post(`/coisas/${ID}`)
      .send({ label: 'Morna' });
    const [, , target, details] = mocks.recordAudit.mock.calls[0];
    expect(target).toBe(ID);
    expect(details).toMatchObject({ createdId: CREATED });
  });

  it('204 sem corpo também entra (remoção)', async () => {
    const res = await request(appWith(204)).delete(`/coisas/${ID}`);
    expect(res.status).toBe(204);
    expect(mocks.recordAudit).toHaveBeenCalledOnce();
  });

  it('id que não é uuid não vira alvo (a coluna é uuid), mas fica nos params', async () => {
    await request(appWith(200, {})).patch('/coisas/abc');
    const [, , target, details] = mocks.recordAudit.mock.calls[0];
    expect(target).toBeNull();
    expect(details).toMatchObject({ params: { id: 'abc' } });
  });

  it.each([400, 403, 404, 409, 500])('não registra quando a ação falha (%i)', async (status) => {
    const res = await request(appWith(status, { error: 'não' })).patch(`/coisas/${ID}`);
    expect(res.status).toBe(status);
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('omite campos com cara de segredo, em qualquer nível', async () => {
    await request(appWith(200, {}))
      .post('/coisas')
      .send({ nome: 'x', password: '123', nested: [{ accessToken: 'abc', ok: 1 }] });

    expect(mocks.recordAudit.mock.calls[0][3].body).toEqual({
      nome: 'x',
      password: '[omitido]',
      nested: [{ accessToken: '[omitido]', ok: 1 }],
    });
  });

  it('guarda os filtros da URL (exportação)', async () => {
    await request(appWith(200, {})).get('/coisas?from=2026-10-01&to=2026-10-31');
    expect(mocks.recordAudit.mock.calls[0][3]).toEqual({
      query: { from: '2026-10-01', to: '2026-10-31' },
    });
  });

  it('body grande demais vira só o tamanho', async () => {
    await request(appWith(200, {}))
      .post('/coisas')
      .send({ texto: 'a'.repeat(70_000) });
    expect(mocks.recordAudit.mock.calls[0][3]).toMatchObject({ truncated: true });
  });

  it('a resposta só sai depois de gravar (na Vercel, depois pode ser tarde)', async () => {
    let finishRecording!: () => void;
    mocks.recordAudit.mockReturnValue(new Promise<void>((r) => (finishRecording = r)));

    let answered = false;
    const pending = request(appWith(200, { ok: true }))
      .patch(`/coisas/${ID}`)
      .then((res) => {
        answered = true;
        return res;
      });

    await vi.waitFor(() => expect(mocks.recordAudit).toHaveBeenCalled());
    expect(answered).toBe(false);
    finishRecording();
    expect((await pending).body).toEqual({ ok: true });
  });

  it('falha ao gravar não derruba a resposta', async () => {
    mocks.recordAudit.mockRejectedValue(new Error('banco fora'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(appWith(200, { ok: true })).patch(`/coisas/${ID}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    spy.mockRestore();
  });
});

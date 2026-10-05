import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { requireCleanupSecret } from './internalAuth';

function mockReqRes(authHeader?: string) {
  const req = { headers: { authorization: authHeader } } as never;
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() } as never;
  const next = vi.fn();
  return { req, res, next };
}

describe('requireCleanupSecret', () => {
  const ORIGINAL_SECRET = process.env.ATTACHMENTS_CLEANUP_SECRET;

  beforeEach(() => {
    delete process.env.ATTACHMENTS_CLEANUP_SECRET;
  });

  afterAll(() => {
    if (ORIGINAL_SECRET !== undefined) process.env.ATTACHMENTS_CLEANUP_SECRET = ORIGINAL_SECRET;
  });

  it('sem ATTACHMENTS_CLEANUP_SECRET configurado, devolve 503 (nunca aberto por padrão)', () => {
    const { req, res, next } = mockReqRes('Bearer qualquer-coisa');
    requireCleanupSecret(req, res, next);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });

  it('sem header Authorization, devolve 401', () => {
    process.env.ATTACHMENTS_CLEANUP_SECRET = 'segredo-correto';
    const { req, res, next } = mockReqRes(undefined);
    requireCleanupSecret(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('com o segredo errado, devolve 401', () => {
    process.env.ATTACHMENTS_CLEANUP_SECRET = 'segredo-correto';
    const { req, res, next } = mockReqRes('Bearer segredo-errado');
    requireCleanupSecret(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('com o segredo certo, chama next() e não responde nada', () => {
    process.env.ATTACHMENTS_CLEANUP_SECRET = 'segredo-correto';
    const { req, res, next } = mockReqRes('Bearer segredo-correto');
    requireCleanupSecret(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('segredo certo mas sem o prefixo "Bearer ", devolve 401', () => {
    process.env.ATTACHMENTS_CLEANUP_SECRET = 'segredo-correto';
    const { req, res, next } = mockReqRes('segredo-correto');
    requireCleanupSecret(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});

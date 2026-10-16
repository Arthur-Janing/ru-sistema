import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createNotification,
  listActiveNotifications,
  pushPayload,
  pushTtlSeconds,
} from './notifications.service';

// RF15 — disparo do aviso: grava, envia push para cada aparelho inscrito,
// apaga as inscrições que o serviço de push diz que não existem mais e
// registra quantos receberam/falharam no histórico.

const mocks = vi.hoisted(() => ({
  configured: true,
  sendPush: vi.fn(),
  // chamadas encadeadas por tabela: [tabela, método, ...args]
  calls: [] as unknown[][],
  subscriptions: [] as { endpoint: string; p256dh: string; auth: string }[],
}));

vi.mock('../lib/webPush', () => ({
  isPushConfigured: () => mocks.configured,
  getVapidPublicKey: () => (mocks.configured ? 'chave-publica' : null),
  sendPush: (...args: unknown[]) => mocks.sendPush(...args),
}));

const ROW = {
  id: '6f1c2a4e-0000-4000-8000-000000000001',
  title: 'RU fechado',
  body: 'Feriado de 12/10.',
  priority: 'importante',
  action: 'cardapio',
  created_at: '2026-10-01T15:00:00Z',
  expires_at: null,
  push_sent: 0,
  push_failed: 0,
  profiles: { name: 'Admin' },
};

vi.mock('../lib/supabase', () => {
  function builder(table: string) {
    const b: Record<string, unknown> = {};
    for (const method of [
      'select',
      'insert',
      'update',
      'delete',
      'eq',
      'in',
      'gte',
      'or',
      'order',
      'range',
      'limit',
    ]) {
      b[method] = (...args: unknown[]) => {
        mocks.calls.push([table, method, ...args]);
        return b;
      };
    }
    b.single = async () => ({ data: ROW, error: null });
    b.then = (resolve: (v: unknown) => unknown) =>
      Promise.resolve(
        table === 'push_subscriptions'
          ? { data: mocks.subscriptions, error: null }
          : { data: null, error: null }
      ).then(resolve);
    return b;
  }
  return { supabase: { from: (table: string) => builder(table) } };
});

const NOW = new Date('2026-10-01T15:00:00Z');

function target(n: number) {
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, p256dh: 'p', auth: 'a' };
}

beforeEach(() => {
  mocks.configured = true;
  mocks.calls = [];
  mocks.subscriptions = [];
  mocks.sendPush.mockReset();
});

describe('createNotification', () => {
  const input = {
    title: ROW.title,
    body: ROW.body,
    priority: 'importante' as const,
    action: 'cardapio' as const,
    expiresAt: null,
  };

  it('envia para todos os aparelhos, limpa os que sumiram e registra o resultado', async () => {
    mocks.subscriptions = [target(1), target(2), target(3)];
    mocks.sendPush
      .mockResolvedValueOnce('sent')
      .mockResolvedValueOnce('gone')
      .mockRejectedValueOnce(Object.assign(new Error('503'), { statusCode: 503 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await createNotification(input, 'admin-1', NOW);

    expect(result).toMatchObject({ id: ROW.id, pushSent: 1, pushFailed: 1 });
    expect(mocks.calls).toContainEqual([
      'notifications',
      'insert',
      expect.objectContaining({
        title: 'RU fechado',
        created_by_id: 'admin-1',
      }),
    ]);

    const [, payload, options] = mocks.sendPush.mock.calls[0];
    expect(JSON.parse(payload)).toMatchObject({ title: 'RU fechado', url: '/?aba=cardapio' });
    expect(options).toMatchObject({ urgency: 'high', topic: ROW.id.replace(/-/g, '') });
    expect(options.topic).toHaveLength(32);

    expect(mocks.calls).toContainEqual([
      'push_subscriptions',
      'in',
      'endpoint',
      [target(2).endpoint],
    ]);
    expect(mocks.calls).toContainEqual([
      'notifications',
      'update',
      { push_sent: 1, push_failed: 1 },
    ]);
  });

  it('sem chaves VAPID: só grava o aviso, sem tentar push', async () => {
    mocks.configured = false;
    mocks.subscriptions = [target(1)];

    const result = await createNotification(input, 'admin-1', NOW);

    expect(result).toMatchObject({ pushSent: 0, pushFailed: 0 });
    expect(mocks.sendPush).not.toHaveBeenCalled();
  });

  it('sem nenhum aparelho inscrito: grava com 0 enviados', async () => {
    const result = await createNotification(input, 'admin-1', NOW);
    expect(result).toMatchObject({ pushSent: 0, pushFailed: 0 });
    expect(mocks.sendPush).not.toHaveBeenCalled();
  });
});

describe('listActiveNotifications', () => {
  it('aviso com "exibir até" vale até a data; sem data, só os últimos 30 dias', async () => {
    await listActiveNotifications(NOW);

    // antes: .gte('created_at', 30 dias atrás) valia para todos, e um aviso
    // com validade de 2 meses sumia do sino no 31º dia
    expect(mocks.calls).toContainEqual([
      'notifications',
      'or',
      'expires_at.gt.2026-10-01T15:00:00.000Z,and(expires_at.is.null,created_at.gte.2026-09-01T15:00:00.000Z)',
    ]);
    expect(mocks.calls.some(([, method]) => method === 'gte')).toBe(false);
  });
});

describe('pushTtlSeconds', () => {
  it('sem validade: 7 dias', () => {
    expect(pushTtlSeconds(null, NOW)).toBe(7 * 24 * 3600);
  });

  it('com validade: até ela, limitado a 28 dias e nunca negativo', () => {
    expect(pushTtlSeconds('2026-10-01T16:00:00Z', NOW)).toBe(3600);
    expect(pushTtlSeconds('2027-10-01T00:00:00Z', NOW)).toBe(28 * 24 * 3600);
    expect(pushTtlSeconds('2026-09-01T00:00:00Z', NOW)).toBe(0);
  });
});

describe('pushPayload', () => {
  it('sem ação abre a raiz do app', () => {
    const payload = JSON.parse(
      pushPayload({
        id: 'x',
        title: 't',
        body: 'b',
        priority: 'normal',
        action: null,
        createdAt: '',
        expiresAt: null,
      })
    );
    expect(payload.url).toBe('/');
  });
});

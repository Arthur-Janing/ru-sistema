import { describe, expect, it } from 'vitest';
import {
  endOfRuDay,
  isAllowedPushEndpoint,
  parseNotificationInput,
  parsePushSubscription,
} from './notifications';

// RF15 — validação do aviso escrito pelo admin e da inscrição push enviada
// pelo navegador (aberta, sem login: precisa barrar input arbitrário).

const NOW = new Date('2026-10-01T15:00:00Z'); // 12h em Araranguá

describe('parseNotificationInput', () => {
  it('aceita só título e mensagem, com padrões para o resto', () => {
    const parsed = parseNotificationInput({ title: '  RU fechado  ', body: 'Feriado.' }, NOW);
    expect(parsed.value).toEqual({
      title: 'RU fechado',
      body: 'Feriado.',
      priority: 'normal',
      action: null,
      expiresAt: null,
    });
  });

  it('aceita prioridade, ação e validade', () => {
    const parsed = parseNotificationInput(
      {
        title: 'Cardápio',
        body: 'Saiu o da semana',
        priority: 'importante',
        action: 'cardapio',
        expiresOn: '2026-10-05',
      },
      NOW
    );
    expect(parsed.value).toMatchObject({
      priority: 'importante',
      action: 'cardapio',
      expiresAt: '2026-10-06T02:59:59.999Z', // fim do dia 05/10 em -03:00
    });
  });

  it('validade "hoje" ainda vale; dia que já passou não', () => {
    expect(
      parseNotificationInput({ title: 'a', body: 'b', expiresOn: '2026-10-01' }, NOW).error
    ).toBeUndefined();
    expect(
      parseNotificationInput({ title: 'a', body: 'b', expiresOn: '2026-09-30' }, NOW).error
    ).toMatch(/já passou/);
  });

  it.each([
    [{ body: 'b' }, /title/],
    [{ title: '   ', body: 'b' }, /title/],
    [{ title: 'x'.repeat(81), body: 'b' }, /title/],
    [{ title: 'a' }, /body/],
    [{ title: 'a', body: 'x'.repeat(501) }, /body/],
    [{ title: 'a', body: 'b', priority: 'urgente' }, /priority/],
    [{ title: 'a', body: 'b', action: 'admin' }, /action/],
    [{ title: 'a', body: 'b', expiresOn: '05/10/2026' }, /expiresOn/],
  ])('rejeita %j', (body, message) => {
    expect(parseNotificationInput(body, NOW).error).toMatch(message);
  });
});

describe('endOfRuDay', () => {
  it('é 23:59:59.999 no horário de Brasília', () => {
    expect(endOfRuDay('2026-12-31')).toBe('2027-01-01T02:59:59.999Z');
  });
});

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:123',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QK7abc',
    'https://wns2-bn3p.notify.windows.com/w/?token=abc',
  ])('aceita serviço de push real: %s', (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc', // sem TLS
    'https://fcm.googleapis.com:8443/fcm/send/abc', // porta fora do padrão
    'https://user:pass@fcm.googleapis.com/fcm/send/abc',
    'https://evilfcm.googleapis.com.attacker.com/x',
    'https://notfcm.googleapis.com.evil/x',
    'https://localhost/x',
    'https://169.254.169.254/latest/meta-data',
    'https://exemplo.com/push',
    'não é url',
  ])('recusa %s', (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(false);
  });
});

describe('parsePushSubscription', () => {
  const p256dh = Buffer.alloc(65, 4).toString('base64url');
  const auth = Buffer.alloc(16, 7).toString('base64url');
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';

  it('aceita a inscrição no formato de PushSubscription.toJSON()', () => {
    const parsed = parsePushSubscription({
      endpoint,
      expirationTime: null,
      keys: { p256dh, auth },
    });
    expect(parsed.value).toEqual({ endpoint, keys: { p256dh, auth } });
  });

  it('recusa endpoint fora da lista de serviços de push', () => {
    expect(
      parsePushSubscription({ endpoint: 'https://exemplo.com/x', keys: { p256dh, auth } }).error
    ).toMatch(/endpoint/);
  });

  it.each([
    [{ p256dh, auth: 'curto' }],
    [{ p256dh: Buffer.alloc(33).toString('base64url'), auth }],
    [{ p256dh: 'não é base64!', auth }],
    [{ p256dh }],
    [undefined],
  ])('recusa chaves inválidas %j', (keys) => {
    expect(parsePushSubscription({ endpoint, keys }).error).toMatch(/keys/);
  });

  it('recusa corpo vazio', () => {
    expect(parsePushSubscription(undefined).error).toMatch(/endpoint/);
  });
});

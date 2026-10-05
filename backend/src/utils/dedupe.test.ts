import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dedupeKey, ipHashKey } from './dedupe';

// dedupeKey/ipHashKey nunca podem devolver o valor original (RF14 + LGPD):
// só um HMAC, determinístico pro mesmo segredo + entrada.

describe('dedupeKey', () => {
  const ORIGINAL = process.env.EVALUATION_HASH_SECRET;
  beforeEach(() => {
    process.env.EVALUATION_HASH_SECRET = 'segredo-de-teste';
  });
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.EVALUATION_HASH_SECRET;
    else process.env.EVALUATION_HASH_SECRET = ORIGINAL;
  });

  it('prefixa com "d:" pra aparelho e "u:" pra conta, sem conter o valor original', () => {
    const device = dedupeKey({ deviceId: 'aparelho-123' });
    const user = dedupeKey({ userId: 'conta-456' });

    expect(device).toMatch(/^d:/);
    expect(user).toMatch(/^u:/);
    expect(device).not.toContain('aparelho-123');
    expect(user).not.toContain('conta-456');
  });

  it('é determinístico: a mesma entrada gera sempre a mesma chave', () => {
    expect(dedupeKey({ deviceId: 'x' })).toBe(dedupeKey({ deviceId: 'x' }));
  });

  it('aparelho e conta com o mesmo valor de texto geram chaves diferentes', () => {
    expect(dedupeKey({ deviceId: 'abc' })).not.toBe(dedupeKey({ userId: 'abc' } as never));
  });

  it('entradas diferentes geram chaves diferentes', () => {
    expect(dedupeKey({ deviceId: 'aparelho-1' })).not.toBe(dedupeKey({ deviceId: 'aparelho-2' }));
  });
});

describe('ipHashKey', () => {
  beforeEach(() => {
    process.env.EVALUATION_HASH_SECRET = 'segredo-de-teste';
  });

  it('prefixa com "ip:" e nunca contém o IP original', () => {
    const key = ipHashKey('203.0.113.7');
    expect(key).toMatch(/^ip:/);
    expect(key).not.toContain('203.0.113.7');
  });

  it('é determinístico e distingue IPs diferentes', () => {
    expect(ipHashKey('203.0.113.7')).toBe(ipHashKey('203.0.113.7'));
    expect(ipHashKey('203.0.113.7')).not.toBe(ipHashKey('203.0.113.8'));
  });

  it('não colide com dedupeKey de aparelho/conta para o mesmo texto', () => {
    expect(ipHashKey('abc')).not.toBe(dedupeKey({ deviceId: 'abc' }));
  });
});

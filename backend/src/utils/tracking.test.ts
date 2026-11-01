import { describe, expect, it } from 'vitest';
import { trackingHash } from './dedupe';
import { formatTrackingCode, generateTrackingCode, normalizeTrackingCode } from './tracking';

describe('código de acompanhamento da denúncia', () => {
  it('gera 12 símbolos do alfabeto de Crockford, diferentes a cada vez', () => {
    const codes = new Set(Array.from({ length: 200 }, generateTrackingCode));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
  });

  it('exibe em grupos de 4', () => {
    expect(formatTrackingCode('K7Q2MX9P4T0B')).toBe('K7Q2-MX9P-4T0B');
  });

  it('aceita o que a pessoa digita: minúsculas, traços, espaços, O por 0 e I/L por 1', () => {
    expect(normalizeTrackingCode('k7q2-mx9p-4tob')).toBe('K7Q2MX9P4T0B');
    expect(normalizeTrackingCode(' K7Q2 MX9P 4T0B ')).toBe('K7Q2MX9P4T0B');
    expect(normalizeTrackingCode('K7Q2-MX9P-4TIL')).toBe('K7Q2MX9P4T11');
  });

  it.each(['', 'K7Q2-MX9P-4T0', 'K7Q2-MX9P-4T0BB', 'U7Q2-MX9P-4T0B', 'K7Q2-MX9P-4T0?'])(
    'recusa %j',
    (input) => {
      expect(normalizeTrackingCode(input)).toBeNull();
    }
  );

  it('recusa o que não é texto', () => {
    expect(normalizeTrackingCode(undefined)).toBeNull();
    expect(normalizeTrackingCode(42)).toBeNull();
  });

  it('o HMAC não contém o código e é estável', () => {
    const hash = trackingHash('K7Q2MX9P4T0B');
    expect(hash).toBe(trackingHash('K7Q2MX9P4T0B'));
    expect(hash).not.toContain('K7Q2');
    expect(hash).not.toBe(trackingHash('K7Q2MX9P4T0C'));
  });
});

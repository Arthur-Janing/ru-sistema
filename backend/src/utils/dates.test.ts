import { describe, expect, it } from 'vitest';
import { addDays, todayInRuTimeZone } from './dates';
import { dedupeKey } from './dedupe';

describe('todayInRuTimeZone', () => {
  it('usa o dia de Santa Catarina, não o de UTC', () => {
    // 01:30 UTC do dia 29 ainda é 22:30 do dia 28 em São Paulo
    expect(todayInRuTimeZone(new Date('2026-09-29T01:30:00Z'))).toBe('2026-09-28');
    expect(todayInRuTimeZone(new Date('2026-09-29T12:00:00Z'))).toBe('2026-09-29');
  });
});

describe('addDays', () => {
  it('atravessa virada de mês e ano', () => {
    expect(addDays('2026-10-01', -1)).toBe('2026-09-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('dedupeKey', () => {
  it('é estável, não expõe o id e separa aparelho de conta', () => {
    const a = dedupeKey({ deviceId: 'abc-123' });
    expect(a).toBe(dedupeKey({ deviceId: 'abc-123' }));
    expect(a).not.toContain('abc-123');
    expect(a.startsWith('d:')).toBe(true);
    expect(dedupeKey({ userId: 'abc-123' }).startsWith('u:')).toBe(true);
    expect(dedupeKey({ deviceId: 'outro' })).not.toBe(a);
  });
});

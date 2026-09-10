import { describe, expect, it } from 'vitest';
import { isValidDate, isValidMeal, isValidRating } from './validation';

// Cobre a validação de input que o backend usa antes de qualquer escrita
// (RNF Integridade dos Dados — ver docs/requisitos-rastreabilidade.md).

describe('isValidMeal', () => {
  it('aceita almoco e jantar', () => {
    expect(isValidMeal('almoco')).toBe(true);
    expect(isValidMeal('jantar')).toBe(true);
  });

  it('rejeita qualquer outro valor', () => {
    expect(isValidMeal('lanche')).toBe(false);
    expect(isValidMeal('')).toBe(false);
    expect(isValidMeal(undefined)).toBe(false);
    expect(isValidMeal(null)).toBe(false);
    expect(isValidMeal(1)).toBe(false);
  });
});

describe('isValidDate', () => {
  it('aceita datas no formato YYYY-MM-DD', () => {
    expect(isValidDate('2026-09-10')).toBe(true);
    expect(isValidDate('2026-01-01')).toBe(true);
  });

  it('rejeita formatos diferentes ou não-strings', () => {
    expect(isValidDate('10/09/2026')).toBe(false);
    expect(isValidDate('2026-9-10')).toBe(false); // sem zero à esquerda
    expect(isValidDate('2026-09-10T00:00:00Z')).toBe(false);
    expect(isValidDate('')).toBe(false);
    expect(isValidDate(undefined)).toBe(false);
    expect(isValidDate(20260910)).toBe(false);
  });
});

describe('isValidRating', () => {
  it('aceita inteiros de 1 a 5', () => {
    for (let n = 1; n <= 5; n += 1) {
      expect(isValidRating(n)).toBe(true);
    }
  });

  it('rejeita fora do intervalo, não-inteiros e não-números', () => {
    expect(isValidRating(0)).toBe(false);
    expect(isValidRating(6)).toBe(false);
    expect(isValidRating(3.5)).toBe(false);
    expect(isValidRating('5')).toBe(false);
    expect(isValidRating(undefined)).toBe(false);
    expect(isValidRating(null)).toBe(false);
  });
});

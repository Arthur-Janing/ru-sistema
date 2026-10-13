import { describe, expect, it } from 'vitest';
import {
  isValidDate,
  isValidMeal,
  isValidMenuItemFlags,
  isValidNutritionInfo,
  isValidPassword,
  isValidRating,
  isValidRole,
  normalizeFixedItems,
} from './validation';

// Cobre a validação de input que o backend usa antes de qualquer escrita
// (RNF Integridade dos Dados — ver docs/requisitos-rastreabilidade.md).

describe('isValidMeal', () => {
  it('aceita cafe, almoco e jantar', () => {
    expect(isValidMeal('cafe')).toBe(true);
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

  it('rejeita datas que não existem no calendário (o Postgres recusaria com 500)', () => {
    expect(isValidDate('2026-02-31')).toBe(false);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('2026-00-10')).toBe(false);
    expect(isValidDate('2026-04-31')).toBe(false);
    expect(isValidDate('2025-02-29')).toBe(false); // 2025 não é bissexto
  });

  it('aceita 29 de fevereiro em ano bissexto e o último dia de cada mês', () => {
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2026-12-31')).toBe(true);
    expect(isValidDate('2026-04-30')).toBe(true);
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

describe('isValidRole', () => {
  it('aceita admin e usuario', () => {
    expect(isValidRole('admin')).toBe(true);
    expect(isValidRole('usuario')).toBe(true);
  });

  it('rejeita qualquer outro valor', () => {
    expect(isValidRole('superadmin')).toBe(false);
    expect(isValidRole('ADMIN')).toBe(false);
    expect(isValidRole(undefined)).toBe(false);
  });
});

describe('isValidPassword', () => {
  it('exige texto com pelo menos 8 caracteres', () => {
    expect(isValidPassword('12345678')).toBe(true);
    expect(isValidPassword('1234567')).toBe(false);
    expect(isValidPassword('')).toBe(false);
  });

  it('rejeita não-strings', () => {
    expect(isValidPassword(12345678)).toBe(false);
    expect(isValidPassword(undefined)).toBe(false);
    expect(isValidPassword(null)).toBe(false);
  });
});

describe('isValidNutritionInfo', () => {
  it('aceita objeto vazio e combinações parciais dos campos conhecidos', () => {
    expect(isValidNutritionInfo({})).toBe(true);
    expect(isValidNutritionInfo({ calorias: 650 })).toBe(true);
    expect(
      isValidNutritionInfo({
        calorias: 650.5,
        proteinas: 30,
        carboidratos: 0,
        gorduras: 20,
        alergenos: ['glúten', 'leite'],
      })
    ).toBe(true);
  });

  it('rejeita o que não é objeto simples', () => {
    expect(isValidNutritionInfo(null)).toBe(false);
    expect(isValidNutritionInfo(undefined)).toBe(false);
    expect(isValidNutritionInfo('650 kcal')).toBe(false);
    expect(isValidNutritionInfo(650)).toBe(false);
    expect(isValidNutritionInfo([{ calorias: 650 }])).toBe(false);
  });

  it('rejeita chaves desconhecidas (o jsonb não pode virar depósito de qualquer coisa)', () => {
    expect(isValidNutritionInfo({ calorias: 650, sodio: 100 })).toBe(false);
    expect(isValidNutritionInfo({ __proto__: null, hack: 1 })).toBe(false);
  });

  it.each([
    ['negativo', { calorias: -1 }],
    ['texto', { proteinas: '30' }],
    ['NaN', { gorduras: Number.NaN }],
    ['Infinity', { carboidratos: Number.POSITIVE_INFINITY }],
    ['absurdamente alto', { calorias: 1_000_000 }],
  ])('rejeita valor numérico inválido (%s)', (_label, info) => {
    expect(isValidNutritionInfo(info)).toBe(false);
  });

  it.each([
    ['não é lista', { alergenos: 'glúten' }],
    ['item vazio', { alergenos: ['glúten', '  '] }],
    ['item que não é texto', { alergenos: ['glúten', 1] }],
    ['item longo demais', { alergenos: ['x'.repeat(51)] }],
    ['lista longa demais', { alergenos: Array.from({ length: 21 }, (_, i) => `a${i}`) }],
  ])('rejeita alergenos inválidos (%s)', (_label, info) => {
    expect(isValidNutritionInfo(info)).toBe(false);
  });
});

describe('isValidMenuItemFlags', () => {
  it('aceita objeto vazio, só prato principal, só guarnição ou os dois', () => {
    expect(isValidMenuItemFlags({})).toBe(true);
    expect(isValidMenuItemFlags({ main_dish: { lactose: true, gluten: false } })).toBe(true);
    expect(
      isValidMenuItemFlags({ garnish: { lactose: false, gluten: true, animal_origin: true } })
    ).toBe(true);
    expect(
      isValidMenuItemFlags({
        main_dish: { lactose: true, gluten: false },
        garnish: { lactose: false, gluten: true, animal_origin: false },
      })
    ).toBe(true);
  });

  it('rejeita chaves desconhecidas, campos faltando ou valores que não são booleanos', () => {
    expect(isValidMenuItemFlags(null)).toBe(false);
    expect(isValidMenuItemFlags([])).toBe(false);
    expect(isValidMenuItemFlags({ dessert: { lactose: true } })).toBe(false);
    expect(isValidMenuItemFlags({ main_dish: { lactose: true } })).toBe(false);
    expect(isValidMenuItemFlags({ main_dish: { lactose: 'sim', gluten: false } })).toBe(false);
    expect(isValidMenuItemFlags({ garnish: { lactose: false, gluten: true } })).toBe(false);
    expect(
      isValidMenuItemFlags({ main_dish: { lactose: true, gluten: false, animal_origin: true } })
    ).toBe(false);
  });
});

// RF01/RF02 — itens fixos (lista padrão e a ajustada por refeição, sql/016)
describe('normalizeFixedItems', () => {
  it('ausente ou null vira null (usa a lista padrão)', () => {
    expect(normalizeFixedItems(undefined, 20, 60)).toBeNull();
    expect(normalizeFixedItems(null, 20, 60)).toBeNull();
  });

  it('apara cada item e aceita lista vazia (sem itens fixos nesta refeição)', () => {
    expect(normalizeFixedItems([' Arroz branco ', 'Feijão preto'], 20, 60)).toEqual([
      'Arroz branco',
      'Feijão preto',
    ]);
    expect(normalizeFixedItems([], 20, 60)).toEqual([]);
  });

  it('recusa o que não é lista de textos curtos e não vazios', () => {
    expect(normalizeFixedItems('Arroz', 20, 60)).toBeUndefined();
    expect(normalizeFixedItems({ 0: 'Arroz' }, 20, 60)).toBeUndefined();
    expect(normalizeFixedItems([42], 20, 60)).toBeUndefined();
    expect(normalizeFixedItems(['Arroz', '   '], 20, 60)).toBeUndefined();
    expect(normalizeFixedItems(['a'.repeat(61)], 20, 60)).toBeUndefined();
    expect(normalizeFixedItems(['a', 'b', 'c'], 2, 60)).toBeUndefined();
  });
});

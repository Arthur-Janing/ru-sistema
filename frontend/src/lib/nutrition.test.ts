import { describe, expect, it } from 'vitest';
import {
  emptyNutritionFields,
  formatAllergens,
  formatNutritionSummary,
  parseAllergens,
  parseNutritionForm,
} from './nutrition';

describe('parseAllergens', () => {
  it('separa por vírgula ou ponto e vírgula, limpa espaços e remove duplicatas', () => {
    expect(parseAllergens(' Glúten, leite;  ovos , GLÚTEN ,, ')).toEqual([
      'Glúten',
      'leite',
      'ovos',
    ]);
  });

  it('texto vazio vira lista vazia', () => {
    expect(parseAllergens('')).toEqual([]);
    expect(parseAllergens(' , ; ')).toEqual([]);
  });
});

describe('parseNutritionForm', () => {
  it('formulário vazio não gera informação nutricional', () => {
    expect(parseNutritionForm(emptyNutritionFields)).toEqual({});
  });

  it('converte números (vírgula ou ponto) e alérgenos, omitindo campos vazios', () => {
    const result = parseNutritionForm({
      calorias: '650',
      proteinas: '30,5',
      carboidratos: '',
      gorduras: '20.25',
      alergenos: 'glúten, leite',
    });

    expect(result).toEqual({
      info: { calorias: 650, proteinas: 30.5, gorduras: 20.25, alergenos: ['glúten', 'leite'] },
    });
  });

  it('aceita zero como valor válido', () => {
    expect(parseNutritionForm({ ...emptyNutritionFields, carboidratos: '0' })).toEqual({
      info: { carboidratos: 0 },
    });
  });

  it.each([
    ['texto', 'abc'],
    ['negativo', '-3'],
    ['infinito', 'Infinity'],
  ])('rejeita número inválido (%s) apontando o campo', (_label, value) => {
    const result = parseNutritionForm({ ...emptyNutritionFields, proteinas: value });
    expect(result.info).toBeUndefined();
    expect(result.error).toContain('Proteínas');
  });
});

describe('formatNutritionSummary', () => {
  it('monta o resumo na ordem kcal · P · C · G, com vírgula decimal', () => {
    expect(
      formatNutritionSummary({ calorias: 650, proteinas: 30.5, carboidratos: 80, gorduras: 20 })
    ).toBe('650 kcal · P 30,5 g · C 80 g · G 20 g');
  });

  it('mostra só o que foi informado (inclusive zero)', () => {
    expect(formatNutritionSummary({ calorias: 400 })).toBe('400 kcal');
    expect(formatNutritionSummary({ carboidratos: 0 })).toBe('C 0 g');
  });

  it('devolve null quando não há valores numéricos', () => {
    expect(formatNutritionSummary(null)).toBeNull();
    expect(formatNutritionSummary(undefined)).toBeNull();
    expect(formatNutritionSummary({})).toBeNull();
    expect(formatNutritionSummary({ alergenos: ['leite'] })).toBeNull();
  });
});

describe('formatAllergens', () => {
  it('junta a lista em texto', () => {
    expect(formatAllergens({ alergenos: ['glúten', 'leite'] })).toBe('glúten, leite');
  });

  it('devolve null sem alérgenos', () => {
    expect(formatAllergens({ alergenos: [] })).toBeNull();
    expect(formatAllergens({ calorias: 1 })).toBeNull();
    expect(formatAllergens(null)).toBeNull();
  });
});

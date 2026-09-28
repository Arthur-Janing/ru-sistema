import { describe, expect, it } from 'vitest';
import { isNegativeAnswer, mealForHour, suggestMeals } from './evaluation';

// Sugestão de refeição e regra de resposta negativa (tela Avaliar).

describe('mealForHour', () => {
  it('café até 10h, almoço até 16h, jantar depois', () => {
    expect(mealForHour(7)).toBe('cafe');
    expect(mealForHour(12)).toBe('almoco');
    expect(mealForHour(19)).toBe('jantar');
  });
});

describe('suggestMeals', () => {
  it('às 13h de uma quarta: hoje almoço, hoje café, ontem jantar, ontem almoço', () => {
    // 2026-09-30 é quarta-feira
    expect(suggestMeals('2026-09-30', 13, 3)).toEqual([
      { date: '2026-09-30', meal: 'almoco' },
      { date: '2026-09-30', meal: 'cafe' },
      { date: '2026-09-29', meal: 'jantar' },
      { date: '2026-09-29', meal: 'almoco' },
    ]);
  });

  it('na segunda de manhã sugere o domingo (o RU abre todos os dias)', () => {
    // 2026-09-28 é segunda-feira
    expect(suggestMeals('2026-09-28', 8, 3)).toEqual([
      { date: '2026-09-28', meal: 'cafe' },
      { date: '2026-09-27', meal: 'jantar' },
      { date: '2026-09-27', meal: 'almoco' },
      { date: '2026-09-27', meal: 'cafe' },
    ]);
  });

  it('respeita a janela retroativa', () => {
    expect(suggestMeals('2026-09-30', 8, 0)).toEqual([{ date: '2026-09-30', meal: 'cafe' }]);
  });
});

describe('isNegativeAnswer', () => {
  it('escala: Ruim e Péssimo; Sim/Não: a resposta negativa configurada', () => {
    const escala = { kind: 'escala' as const, negative_answer: null };
    expect(isNegativeAnswer(escala, 'ruim')).toBe(true);
    expect(isNegativeAnswer(escala, 'pessimo')).toBe(true);
    expect(isNegativeAnswer(escala, 'regular')).toBe(false);

    const simNao = { kind: 'sim_nao' as const, negative_answer: 'nao' as const };
    expect(isNegativeAnswer(simNao, 'nao')).toBe(true);
    expect(isNegativeAnswer(simNao, 'sim')).toBe(false);
    expect(isNegativeAnswer(simNao, undefined)).toBe(false);
  });
});

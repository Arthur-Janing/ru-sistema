import { describe, expect, it } from 'vitest';
import { compareMeals, MEALS } from './meals';
import type { Meal } from '../types';

describe('compareMeals', () => {
  it('ordena na ordem do dia (café → almoço → jantar), não alfabética', () => {
    const meals: Meal[] = ['jantar', 'almoco', 'cafe'];
    expect([...meals].sort(compareMeals)).toEqual([...MEALS]);
  });
});

import type { Meal } from '../types';

// Refeições servidas pelo RU (RF01–RF08), em ordem cronológica do dia —
// mesma lista validada no backend (backend/src/types/menu.ts, MEALS).
// Ordenar pelo texto do valor daria almoco < cafe < jantar, então toda
// listagem por refeição deve usar compareMeals.
export const MEALS: readonly Meal[] = ['cafe', 'almoco', 'jantar'];

export const MEAL_LABELS: Record<Meal, string> = {
  cafe: 'Café da manhã',
  almoco: 'Almoço',
  jantar: 'Jantar',
};

// Rótulo curto para controles apertados (segmented de 3 opções no celular).
export const MEAL_SHORT_LABELS: Record<Meal, string> = {
  cafe: 'Café',
  almoco: 'Almoço',
  jantar: 'Jantar',
};

export function compareMeals(a: Meal, b: Meal) {
  return MEALS.indexOf(a) - MEALS.indexOf(b);
}

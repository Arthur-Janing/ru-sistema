import { Meal } from './menu';

// RF09–RF11 — refeições servidas e resto-ingesta por refeição (sql/026).
// Espelha public.meal_production; tudo opcional (null = não registrado).
export interface MealProduction {
  date: string;
  meal: Meal;
  servedCount: number | null;
  distributedKg: number | null;
  leftoverKg: number | null;
  surplusKg: number | null;
}

// Referência usual em gestão de restaurante coletivo: índice de
// resto-ingesta de até 10% do que foi distribuído é aceitável; acima
// disso o cardápio ou o preparo merecem revisão.
export const REST_INDEX_LIMIT = 10;

export interface ProductionReport {
  // refeições do período com algum registro de produção
  slots: number;
  served: number;
  // avaliações ÷ refeições servidas, só nas refeições com o número servido
  participation: { evaluations: number; served: number; rate: number | null } | null;
  // resto ÷ distribuído (%) e resto por pessoa (g), nas refeições com os dois pesos
  rest: {
    distributedKg: number;
    leftoverKg: number;
    index: number | null;
    perCapitaG: number | null;
  } | null;
  surplus: { kg: number; perCapitaG: number | null } | null;
  byMeal: {
    meal: Meal;
    served: number;
    participationRate: number | null;
    restIndex: number | null;
  }[];
  // pratos com resto registrado, do maior índice para o menor, com a nota
  dishes: {
    mainDish: string;
    slots: number;
    restIndex: number | null;
    leftoverPerCapitaG: number | null;
    average: number | null;
    answered: number;
    negatives: number;
  }[];
  restLimit: number;
}

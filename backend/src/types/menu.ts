// Tipos ligados a MenuEntry (RF01/RF02/RF03/RF04).
// Espelha a tabela public.menu_entries (ver sql/002_create_menu_entries.sql).

// Ordem cronológica do dia — usada para validar e para ordenar listagens
// (ordenar pelo texto daria almoco < cafe < jantar).
export const MEALS = ['cafe', 'almoco', 'jantar'] as const;

export type Meal = (typeof MEALS)[number];

// Rótulos legíveis (CSV/relatórios) — mesmos de frontend/src/lib/meals.ts.
export const MEAL_LABELS: Record<Meal, string> = {
  cafe: 'Café da manhã',
  almoco: 'Almoço',
  jantar: 'Jantar',
};

// Informação nutricional opcional de uma refeição (coluna jsonb nutrition_info).
// Todos os campos são opcionais; valores numéricos >= 0. Validado em
// utils/validation.ts (isValidNutritionInfo) antes de gravar.
export interface NutritionInfo {
  calorias?: number; // kcal
  proteinas?: number; // g
  carboidratos?: number; // g
  gorduras?: number; // g
  alergenos?: string[];
}

export interface MenuEntry {
  id: string;
  date: string;
  meal: Meal;
  main_dish: string;
  sides: string | null;
  dessert: string | null;
  nutrition_info: Record<string, unknown> | null;
  created_by_id: string | null;
  created_at: string;
  updated_at: string;
}

// Payload aceito em POST /menu (nomes em camelCase, como chega do frontend).
export interface CreateMenuEntryInput {
  date: string;
  meal: Meal;
  mainDish: string;
  sides?: string | null;
  dessert?: string | null;
  nutritionInfo?: NutritionInfo | null;
}

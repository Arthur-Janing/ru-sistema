// Ordem do dia e rótulos em lib/meals.ts
export type Meal = 'cafe' | 'almoco' | 'jantar';

export type Role = 'admin' | 'usuario';

// Espelha a tabela profiles / resposta de GET /auth/me
export interface Profile {
  id: string;
  email?: string;
  name: string;
  role: Role;
}

// Informação nutricional opcional (coluna jsonb nutrition_info) — mesma forma
// validada no backend (utils/validation.ts, isValidNutritionInfo).
export interface NutritionInfo {
  calorias?: number; // kcal
  proteinas?: number; // g
  carboidratos?: number; // g
  gorduras?: number; // g
  alergenos?: string[];
}

// Espelha a tabela menu_entries (backend/sql) — o backend devolve as linhas
// do Supabase como estão no banco, em snake_case.
export interface MenuEntry {
  id: string;
  date: string; // YYYY-MM-DD
  meal: Meal;
  main_dish: string;
  sides: string | null;
  dessert: string | null;
  nutrition_info: NutritionInfo | null;
  created_by_id: string | null;
  created_at?: string;
  updated_at: string;
}

// Espelha a tabela reviews
export interface Review {
  id: string;
  date: string;
  meal: Meal;
  rating: number;
  comment: string | null;
  anonymous: boolean;
  user_id: string | null;
  created_at: string;
}

// Resposta de GET /auth/users (RF12 — gerenciamento de usuários)
export interface AdminUser {
  id: string;
  email?: string;
  name: string;
  role: Role;
}

// Resposta de GET /reviews/summary
export interface ReviewSummary {
  date: string;
  meal: Meal;
  averageRating: number;
  count: number;
}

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

// "Contém lácteos / contém glúten" do prato principal e da guarnição, e
// "adição intencional de origem animal" da guarnição — como o quadro do RU
// declara hoje (coluna jsonb item_flags, sql/015). Validado em
// utils/validation.ts (isValidMenuItemFlags).
export interface DishFlags {
  lactose: boolean;
  gluten: boolean;
}

export interface GarnishFlags extends DishFlags {
  animal_origin: boolean;
}

export interface MenuItemFlags {
  main_dish?: DishFlags;
  garnish?: GarnishFlags;
}

export interface MenuEntry {
  id: string;
  date: string;
  meal: Meal;
  main_dish: string;
  sides: string | null;
  garnish: string | null;
  salads: string | null;
  dessert: string | null;
  item_flags: MenuItemFlags | null;
  // itens fixos só desta refeição (sql/016); null = lista padrão de MenuSettings
  fixed_items: string[] | null;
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
  garnish?: string | null;
  salads?: string | null;
  dessert?: string | null;
  itemFlags?: MenuItemFlags | null;
  // ausente/null = usa os itens fixos padrão; lista (mesmo vazia) = só nesta refeição
  fixedItems?: string[] | null;
  nutritionInfo?: NutritionInfo | null;
}

// Configurações do cardápio (app_settings, sql/015): itens servidos todo
// dia (padrão — cada refeição pode trocar a lista, sql/016), nutricionista
// responsável (nome + CRN) e aviso no topo do cardápio.
export interface MenuSettings {
  fixedItems: string[];
  nutritionist: string;
  notice: string;
}

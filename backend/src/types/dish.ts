// RF01/RF02 — catálogo de pratos do cardápio (sql/028). Mesmos códigos no
// frontend (frontend/src/types), que mostra cada seção com o rótulo do
// quadro do RU.

// Seções do quadro: itens fixos, carne (prato principal), guarnição,
// saladas e sobremesa.
export const DISH_CATEGORIES = ['fixo', 'carne', 'guarnicao', 'salada', 'sobremesa'] as const;
export type DishCategory = (typeof DISH_CATEGORIES)[number];

export interface Dish {
  id: string;
  category: DishCategory;
  name: string;
  lactose: boolean;
  gluten: boolean;
  animal_origin: boolean;
  active: boolean;
  updated_at: string;
}

// Corpo de POST /dishes e PATCH /dishes/:id, já validado (camelCase, como
// chega do frontend).
export interface DishInput {
  category?: DishCategory;
  name?: string;
  lactose?: boolean;
  gluten?: boolean;
  animalOrigin?: boolean;
  active?: boolean;
}

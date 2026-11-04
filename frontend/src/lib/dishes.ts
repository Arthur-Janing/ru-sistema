import type { Dish, DishCategory } from '../types';

// RF01/RF02 — catálogo de pratos (GET /dishes): rótulos das seções do quadro
// do RU e a busca usada na lista de escolha do cardápio. Funções puras.

export const DISH_CATEGORIES: DishCategory[] = [
  'fixo',
  'carne',
  'guarnicao',
  'salada',
  'sobremesa',
];

export const DISH_CATEGORY_LABELS: Record<DishCategory, string> = {
  fixo: 'Fixo',
  carne: 'Carne',
  guarnicao: 'Guarnição',
  salada: 'Saladas',
  sobremesa: 'Sobremesa',
};

// Que marcações do quadro cada seção declara: carne tem lácteos e glúten;
// guarnição também a adição de origem animal; as outras, nenhuma.
export function categoryFlags(
  category: DishCategory
): (keyof Pick<Dish, 'lactose' | 'gluten' | 'animal_origin'>)[] {
  if (category === 'carne') return ['lactose', 'gluten'];
  if (category === 'guarnicao') return ['lactose', 'gluten', 'animal_origin'];
  return [];
}

// Itens fixos vão para a lista de itens fixos (até 60 caracteres cada,
// menu.controller.ts); os demais, para os campos de até 200.
export function maxNameLength(category: DishCategory) {
  return category === 'fixo' ? 60 : 200;
}

// Minúsculas, sem acento, só letras e números — "Almôndegas" acha
// "almondegas". Mesma regra da chave única do banco (dish_name_key, sql/029).
export function normalizeDishName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function sameDishName(a: string, b: string) {
  return normalizeDishName(a) === normalizeDishName(b);
}

// O prato do catálogo com este nome, na seção (ativo ou não).
export function findDish(dishes: Dish[], category: DishCategory, name: string): Dish | undefined {
  const key = normalizeDishName(name);
  if (!key) return undefined;
  return dishes.find((d) => d.category === category && normalizeDishName(d.name) === key);
}

// Mais usados no cardápio primeiro (`uses`, sql/030); empate em ordem
// alfabética.
export function byUse(a: Dish, b: Dish) {
  return (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name, 'pt-BR');
}

// Nomes ativos de uma seção, dos mais usados para os menos (os botões de
// itens fixos).
export function activeNamesByUse(dishes: Dish[], category: DishCategory): string[] {
  return dishes
    .filter((d) => d.category === category && d.active)
    .sort(byUse)
    .map((d) => d.name);
}

/**
 * Pratos ativos da seção que combinam com o que foi digitado: cada palavra
 * digitada precisa aparecer no nome ("fran ervas" acha "Frango assado c/
 * ervas"). Primeiro os que começam pelo texto, depois os que têm uma palavra
 * começando por ele, depois o resto — e, dentro de cada grupo, os mais
 * usados no cardápio primeiro. Sem texto, a seção inteira dos mais usados
 * para os menos.
 */
export function searchDishes(dishes: Dish[], category: DishCategory, query: string): Dish[] {
  const q = normalizeDishName(query);
  const terms = q.split(' ').filter(Boolean);
  const inCategory = dishes.filter((d) => d.category === category && d.active);

  if (terms.length === 0) return [...inCategory].sort(byUse);

  const rank = (name: string) => {
    if (name.startsWith(q)) return 0;
    if (` ${name}`.includes(` ${q}`)) return 1;
    return 2;
  };

  return inCategory
    .map((dish) => ({ dish, key: normalizeDishName(dish.name) }))
    .filter(({ key }) => terms.every((term) => key.includes(term)))
    .sort((a, b) => rank(a.key) - rank(b.key) || byUse(a.dish, b.dish))
    .map(({ dish }) => dish);
}

// "12 vezes no cardápio" (o que a lista mostra ao lado de cada prato).
export function usesLabel(uses: number | undefined): string | null {
  if (!uses) return null;
  return uses === 1 ? '1 vez no cardápio' : `${uses} vezes no cardápio`;
}

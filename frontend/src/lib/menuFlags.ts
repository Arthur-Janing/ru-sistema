import type { DishFlags, GarnishFlags, MenuItemFlags } from '../types';

// RF01/RF03 — sim/não de lácteos, glúten e origem animal por item do
// cardápio, no formato que o quadro do RU usa ("CONTÉM LÁCTEOS: SIM").
// Funções puras, usadas no formulário do admin e na tela pública.

export const EMPTY_DISH_FLAGS: DishFlags = { lactose: false, gluten: false };
export const EMPTY_GARNISH_FLAGS: GarnishFlags = {
  lactose: false,
  gluten: false,
  animal_origin: false,
};

export interface FlagChip {
  key: 'lactose' | 'gluten' | 'animal_origin';
  label: string; // "Lácteos: sim"
  // true = "contém" (destaque); para origem animal, true = tem origem animal
  contains: boolean;
}

const LABELS = {
  lactose: 'Lácteos',
  gluten: 'Glúten',
  animal_origin: 'Origem animal',
} as const;

function chip(key: FlagChip['key'], contains: boolean): FlagChip {
  return { key, label: `${LABELS[key]}: ${contains ? 'sim' : 'não'}`, contains };
}

export function dishFlagChips(flags: DishFlags | undefined): FlagChip[] {
  if (!flags) return [];
  return [chip('lactose', flags.lactose), chip('gluten', flags.gluten)];
}

export function garnishFlagChips(flags: GarnishFlags | undefined): FlagChip[] {
  if (!flags) return [];
  return [
    chip('lactose', flags.lactose),
    chip('gluten', flags.gluten),
    chip('animal_origin', flags.animal_origin),
  ];
}

// Monta o item_flags a enviar: prato principal sempre declarado; guarnição
// só quando há guarnição. Devolve undefined se não há nada a declarar.
export function buildItemFlags(
  mainDish: DishFlags,
  garnishText: string,
  garnish: GarnishFlags
): MenuItemFlags | undefined {
  const flags: MenuItemFlags = { main_dish: { ...mainDish } };
  if (garnishText.trim() !== '') flags.garnish = { ...garnish };
  return flags;
}

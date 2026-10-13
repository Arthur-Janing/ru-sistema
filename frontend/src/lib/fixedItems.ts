// Itens fixos do cardápio (arroz, feijão, proteína vegetal…): a lista padrão
// vem de GET /menu/settings e cada refeição pode trazer a sua em
// menu_entries.fixed_items (sql/016). Os limites espelham o backend
// (menu.controller.ts).

export const MAX_FIXED_ITEMS = 20;

// texto do campo (um item por linha) -> lista enviada à API
export function parseFixedItemsText(text: string): string[] {
  return text
    .split('\n')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

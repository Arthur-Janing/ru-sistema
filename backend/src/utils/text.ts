// Chave de comparação de texto: minúsculas, sem acento, e qualquer coisa que
// não seja letra ou número vira um espaço — "Arroz FRIO!!" → "arroz frio".
// Usada no catálogo de pratos (mesma regra de dish_name_key, sql/029).
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

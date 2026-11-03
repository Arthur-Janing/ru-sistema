// RF08/RF09 — classificação dos comentários por tema, com regras locais
// (sql/027). Tudo roda aqui: nenhum texto sai do sistema.

// Minúsculas, sem acento, e qualquer coisa que não seja letra ou número vira
// um espaço — "Arroz FRIO!!" → "arroz frio".
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// A palavra-chave casa com o começo de uma palavra do comentário: "salgad"
// pega "salgado" e "salgada", "sem sal" pega "veio sem sal", e "frio" não
// pega o meio de outra palavra. Só que "dura" também pegaria "durante" —
// por isso as palavras curtas que começam outras são cadastradas como frase
// ("carne dura").
export function matchesKeyword(normalizedText: string, keyword: string): boolean {
  return keyword !== '' && ` ${normalizedText}`.includes(` ${keyword}`);
}

export function themesOf<T extends { id: string; keywords: string[] }>(
  text: string,
  themes: T[]
): string[] {
  const normalized = normalizeText(text);
  return themes
    .filter((t) => t.keywords.some((k) => matchesKeyword(normalized, k)))
    .map((t) => t.id);
}

// Trecho para exemplo no dashboard: até max caracteres, cortado no fim de
// uma palavra.
export function excerpt(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

// Iniciais para o avatar (cabeçalho e painel admin): "Arthur Janing" -> "AJ".
export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

// Tokens de design do RU Sistema (ver docs/visao-geral.md — paleta e tipografia).
//
// A fonte principal dos tokens é o CSS (index.css, :root) — todo estilo via
// className/style comum deve usar var(--color-...) de lá. Este arquivo só
// existe para os casos em que o valor precisa ser lido em JS/TS puro (ex.:
// cores passadas para props do Recharts/SVG, que não resolvem var(--...)).
// Ao mudar uma cor/fonte, atualizar os dois lugares.

export const colors = {
  paper: '#EDE8D8',
  panel: '#F8F5EA',
  ink: '#23241E',
  steel: '#C9CCC0',
  charcoal: '#22241F',
  mustard: '#D9A62E',
  green: '#3F6B4A',
  red: '#B5432F',
  mustardSoft: '#F6E6BF',
  greenSoft: '#DFE9E0',
  coffee: '#7A4A2A', // café da manhã
  // Azul institucional UFSC — "chrome" oficial, não usar em elementos de
  // personalidade do RU (estrelas, badges de refeição). Ver docs/visao-geral.md.
  ufscBlue: '#004F80',
  ufscBlueDeep: '#021A33',
} as const;

export const fonts = {
  display: "'Oswald', 'Arial Narrow', sans-serif",
  body: "'Work Sans', system-ui, sans-serif",
} as const;

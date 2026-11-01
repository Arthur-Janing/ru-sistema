// RF08/RF09 — temas dos comentários (sql/027), editáveis na aba Perguntas.
export interface CommentTheme {
  id: string;
  label: string;
  // normalizadas: minúsculas, sem acento (utils/themes.ts)
  keywords: string[];
  position: number;
  active: boolean;
}

// GET /comment-themes/report — o que mais apareceu nos comentários do
// período, com o período anterior de mesmo tamanho para comparar.
export interface ThemeReport {
  from: string;
  to: string;
  previous: { from: string; to: string };
  comments: number;
  // comentários com pelo menos um tema
  classified: number;
  // comentários de avaliações com algum problema relatado (resposta
  // negativa ou denúncia) — o "tom", tirado da própria avaliação
  withProblem: number;
  themes: {
    id: string;
    label: string;
    count: number;
    previous: number;
    withProblem: number;
    // trechos de exemplo (só para quem pode ler comentários: aba Histórico)
    examples: string[];
  }[];
  // período com mais comentários do que o teto de leitura
  truncated: boolean;
}

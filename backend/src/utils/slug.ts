// Código estável a partir de um texto ("Ótimo" -> "otimo"), no formato que
// o banco exige para questions.code, answer_types.code e
// answer_options.value (^[a-z0-9_]+$). Um texto que vira código curto
// demais ganha o prefixo informado; um código já usado ganha sufixo
// numérico, em vez de falhar numa validação que o admin não tem como
// corrigir pela tela.
export function slugify(
  text: string,
  taken: Iterable<string> = [],
  { fallback = 'item', min = 1, max = 36 }: { fallback?: string; min?: number; max?: number } = {}
): string {
  let base = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max);
  if (base.length < min) base = `${fallback}${base ? `_${base}` : ''}`;

  const used = new Set(taken);
  let code = base;
  for (let n = 2; used.has(code); n += 1) code = `${base}_${n}`;
  return code;
}

// RF08/RF14 — códigos de acompanhamento das denúncias feitas NESTE aparelho,
// guardados só aqui (localStorage), para a pessoa não precisar anotar. O
// servidor não sabe de onde veio a consulta; quem limpa o navegador perde a
// lista (o código continua valendo se estiver anotado).
const KEY = 'ru-sistema:denuncias';
const MAX = 5;

export function loadSavedCodes(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((c): c is string => typeof c === 'string') : [];
  } catch {
    return [];
  }
}

function store(codes: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(codes));
  } catch {
    // navegador sem armazenamento (aba anônima, bloqueio): fica só na tela
  }
}

// mais recente primeiro, sem repetir, no máximo MAX
export function saveCode(code: string): string[] {
  const codes = [code, ...loadSavedCodes().filter((c) => c !== code)].slice(0, MAX);
  store(codes);
  return codes;
}

export function forgetCode(code: string): string[] {
  const codes = loadSavedCodes().filter((c) => c !== code);
  store(codes);
  return codes;
}

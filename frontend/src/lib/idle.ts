// RF12 — a sessão do painel termina depois de um tempo sem uso (decisão do
// projeto, 10/2026: 8 horas — um dia de trabalho). Sem isso, um computador
// compartilhado na CIAE ficava com o painel aberto para sempre: a sessão se
// renova sozinha (refresh_token) enquanto o navegador guardar os tokens.
// A última atividade fica no localStorage, então vale para todas as abas.

export const IDLE_LIMIT_MS = 8 * 60 * 60 * 1000;
export const IDLE_LOGOUT_MESSAGE =
  'Sua sessão foi encerrada depois de 8 horas sem uso. Entre novamente.';

const ACTIVITY_KEY = 'ru_sistema_last_activity';

export function readLastActivity(): number | null {
  try {
    const value = Number(localStorage.getItem(ACTIVITY_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function markActivity(now = Date.now()): void {
  try {
    localStorage.setItem(ACTIVITY_KEY, String(now));
  } catch {
    // sem storage: o limite de inatividade não tem como ser lembrado
  }
}

// Sem registro de atividade (sessão aberta antes desta regra existir) não
// conta como parada: a contagem começa agora.
export function isIdle(now = Date.now()): boolean {
  const last = readLastActivity();
  return last !== null && now - last > IDLE_LIMIT_MS;
}

// RF10 — relatório mensal: meses como "YYYY-MM", sem fuso (só calendário).

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

export function monthOf(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

// primeiro e último dia do mês
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

// "outubro de 2026"
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} de ${y}`;
}

// O mês fechado mais recente: no dia 1º de novembro, outubro.
export function lastClosedMonth(today: string): string {
  return shiftMonth(monthOf(today), -1);
}

// Aviso "relatório pronto" no painel: os 7 primeiros dias do mês, até a
// pessoa abrir ou dispensar (guardado só neste navegador).
export const REPORT_NOTICE_DAYS = 7;
const SEEN_KEY = 'ru-sistema:relatorio-mensal-visto';

export function shouldShowReportNotice(today: string): boolean {
  if (Number(today.slice(8, 10)) > REPORT_NOTICE_DAYS) return false;
  try {
    return localStorage.getItem(SEEN_KEY) !== lastClosedMonth(today);
  } catch {
    return true;
  }
}

export function markReportNoticeSeen(today: string) {
  try {
    localStorage.setItem(SEEN_KEY, lastClosedMonth(today));
  } catch {
    // sem armazenamento: o aviso volta na próxima visita, sem prejuízo
  }
}

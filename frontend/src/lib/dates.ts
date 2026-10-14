// Utilidades de data usadas nas telas de Cardápio/Avaliar/Admin (RF03/RF04).
// Trabalha só com strings YYYY-MM-DD para evitar problemas de fuso horário.

export function todayISO(): string {
  const now = new Date();
  return toISO(now);
}

export function toISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function fromISO(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

/**
 * Segunda a domingo da semana que contém a data informada — o RU do Campus
 * Araranguá funciona todos os dias, inclusive sábados, domingos e feriados
 * (fonte: ara.ufsc.br/ciae).
 */
export function weekRange(iso: string): { from: string; to: string; days: string[] } {
  const date = fromISO(iso);
  const weekday = date.getDay(); // 0 = domingo ... 6 = sábado
  const diffToMonday = weekday === 0 ? -6 : 1 - weekday;

  const monday = new Date(date);
  monday.setDate(date.getDate() + diffToMonday);

  const days: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const day = new Date(monday);
    day.setDate(monday.getDate() + i);
    days.push(toISO(day));
  }

  return { from: days[0], to: days[days.length - 1], days };
}

// Dias de diferença entre duas datas (to - from), sem efeito de fuso/horário
// de verão: ambas viram meia-noite UTC antes da conta.
export function daysBetween(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

const WEEKDAY_LABELS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export function formatWeekdayLong(iso: string): string {
  return WEEKDAY_LABELS[fromISO(iso).getDay()];
}

export function formatDatePtBr(iso: string): string {
  const date = fromISO(iso);
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// "05/10 às 12:30" — data e hora de um instante ISO (quando a avaliação foi
// respondida, quando o tratamento da denúncia foi registrado).
export function formatDateTimePtBr(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

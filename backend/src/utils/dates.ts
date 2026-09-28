// Datas de refeição são dias do calendário local do RU (America/Sao_Paulo),
// não UTC — na Vercel o processo roda em UTC e, depois das 21h, "hoje" em
// UTC já seria amanhã em Santa Catarina.
const RU_TIME_ZONE = 'America/Sao_Paulo';

export function todayInRuTimeZone(now: Date = new Date()): string {
  // en-CA formata como YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: RU_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

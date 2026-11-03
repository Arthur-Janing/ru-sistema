import type {
  AnsweredOption,
  AnswerOption,
  AnswerType,
  Meal,
  Question,
  ReportTreatmentStatus,
  Scale,
} from '../types';

// RF08 — situação do tratamento de uma denúncia, na ordem do fluxo.
export const REPORT_TREATMENT_OPTIONS: { value: ReportTreatmentStatus; label: string }[] = [
  { value: 'recebida', label: 'Recebida' },
  { value: 'em_apuracao', label: 'Em apuração' },
  { value: 'resolvida', label: 'Resolvida' },
];

export const REPORT_TREATMENT_LABELS: Record<ReportTreatmentStatus, string> = {
  recebida: 'Recebida',
  em_apuracao: 'Em apuração',
  resolvida: 'Resolvida',
};
import { MEALS } from './meals';

// Regras da avaliação por dimensões usadas na tela Avaliar e no painel —
// espelham backend/src/services/evaluation-rules.ts. Funções puras.

// ---------- Tipos de resposta e opções ----------
// As opções de cada pergunta vêm do tipo de resposta cadastrado pelo admin
// (question.answer_type.options): rótulo, pontuação e se indica problema.

// Faixa de pontuação de um tipo (menor e maior score das opções).
export function scaleOf(options: { score: number }[]): Scale {
  if (options.length === 0) return { min: 0, max: 1 };
  const scores = options.map((o) => o.score);
  return { min: Math.min(...scores), max: Math.max(...scores) };
}

// Faixa de até 1 ponto (Sim/Não, 0–1): a média é lida como "% sem problema".
export function isPercentScale(scale: Scale) {
  return scale.max - scale.min <= 1;
}

// Posição de uma pontuação dentro da faixa, de 0 (pior) a 1 (melhor).
export function normalizedScore(scale: Scale, score: number) {
  const range = scale.max - scale.min;
  if (range <= 0) return 1;
  return Math.min(1, Math.max(0, (score - scale.min) / range));
}

// Média legível: "4,20 de 5" numa escala, "87% sem problema" num Sim/Não.
// short=true devolve só o número ("4,20" / "87%"), para células apertadas.
export function formatResult(scale: Scale, average: number | null, short = false) {
  if (average === null) return '—';
  if (isPercentScale(scale)) {
    const pct = `${Math.round(normalizedScore(scale, average) * 100)}%`;
    return short ? pct : `${pct} sem problema`;
  }
  const value = average.toFixed(2);
  return short ? value : `${value} de ${formatScore(scale.max)}`;
}

// Pontuação sem zeros à toa: 5 -> "5", 0.5 -> "0,5"
export function formatScore(score: number) {
  return String(Math.round(score * 100) / 100).replace('.', ',');
}

// Faixa do resultado: bom / atenção / ruim — pela posição da média na
// faixa do tipo (>= 75% bom, >= 50% atenção), o mesmo corte para toda escala.
export function resultTone(scale: Scale, average: number | null): 'good' | 'warn' | 'bad' | null {
  if (average === null) return null;
  const n = normalizedScore(scale, average);
  if (n >= 0.75) return 'good';
  if (n >= 0.5) return 'warn';
  return 'bad';
}

export function optionOf(
  question: Pick<Question, 'answer_type'>,
  optionId: string | undefined
): AnswerOption | undefined {
  if (!optionId) return undefined;
  return question.answer_type.options.find((o) => o.id === optionId);
}

export function isNegativeAnswer(
  question: Pick<Question, 'answer_type'>,
  optionId: string | undefined
): boolean {
  return optionOf(question, optionId)?.negative === true;
}

// "Ótimo · Bom · Regular · Ruim · Péssimo" — prévia das opções de um tipo.
export function describeOptions(type: Pick<AnswerType, 'options'>) {
  return type.options
    .filter((o) => o.active)
    .map((o) => o.label)
    .join(' · ');
}

// Tom da resposta no painel: negativa (vermelho), neutra (meio da faixa,
// mostarda) ou positiva (verde). Sem a faixa (tipo desconhecido), só
// negativa/positiva.
export type AnswerTone = 'positive' | 'neutral' | 'negative';

export function answerTone(option: AnsweredOption, scale?: Scale): AnswerTone {
  if (option.negative) return 'negative';
  if (scale && !isPercentScale(scale) && normalizedScore(scale, option.score) < 0.75) {
    return 'neutral';
  }
  return 'positive';
}

export const ANSWER_TONE_BADGE: Record<AnswerTone, string> = {
  positive: 'badge-green',
  neutral: 'badge-mustard',
  negative: 'badge-red',
};

// Quantas respostas negativas uma avaliação teve — pela opção que valia
// quando a pessoa respondeu (embutida na resposta).
export function countNegativeAnswers(answers: { option: AnsweredOption | null }[]): number {
  return answers.filter((answer) => answer.option?.negative === true).length;
}

// ---------- Datas (YYYY-MM-DD, sem fuso) ----------

function fromISO(iso: string) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function toISO(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function addDays(iso: string, days: number) {
  const date = fromISO(iso);
  date.setDate(date.getDate() + days);
  return toISO(date);
}

// ---------- Sugestão da refeição mais provável ----------

// Refeição "em andamento ou recém-terminada" pela hora do dia — quem avalia
// logo depois de comer vê a sua em primeiro lugar.
export function mealForHour(hour: number): Meal {
  if (hour < 10) return 'cafe';
  if (hour < 16) return 'almoco';
  return 'jantar';
}

export interface MealOption {
  date: string;
  meal: Meal;
}

/**
 * Lista as refeições mais recentes, da provável para trás (ex.: às 13h:
 * Hoje–Almoço, Hoje–Café, Ontem–Jantar, Ontem–Almoço), respeitando a
 * janela retroativa. Não pula fim de semana: o RU de Araranguá abre todos
 * os dias (ver lib/dates.ts, weekRange). Outras refeições da janela ficam na opção
 * "Outra refeição recente".
 */
export function suggestMeals(
  today: string,
  hour: number,
  retroDays: number,
  count = 4
): MealOption[] {
  const earliest = addDays(today, -retroDays);
  const suggestions: MealOption[] = [];
  let date = today;
  let index = MEALS.indexOf(mealForHour(hour));

  while (suggestions.length < count && date >= earliest) {
    suggestions.push({ date, meal: MEALS[index] });

    index -= 1;
    if (index < 0) {
      date = addDays(date, -1);
      index = MEALS.length - 1;
    }
  }

  return suggestions;
}

// RF05 — refeição do link do cartaz com QR code (?refeicao=, ver App.tsx):
// "agora" = a provável pela hora; uma refeição = a vez mais recente em que
// ela foi servida (o QR da fila do jantar lido de manhã cai no jantar de
// ontem). Só vale se estiver entre as sugestões (dentro da janela
// retroativa); fora disso a pessoa escolhe como sempre.
export type MealLink = Meal | 'agora';

export function isMealLink(value: unknown): value is MealLink {
  return value === 'agora' || MEALS.includes(value as Meal);
}

// Link do cartaz: abre o app no Avaliar com a refeição do QR.
export function evaluationLink(origin: string, meal: MealLink) {
  return `${origin}/?aba=avaliar&refeicao=${meal}`;
}

export function mealFromLink(
  link: MealLink,
  today: string,
  hour: number,
  retroDays: number
): MealOption | null {
  const suggestions = suggestMeals(today, hour, retroDays, MEALS.length);
  if (link === 'agora') return suggestions[0] ?? null;
  return suggestions.find((s) => s.meal === link) ?? null;
}

// ---------- Identificação anônima do aparelho ----------

const DEVICE_KEY = 'ru_sistema_device_id';

function randomId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

// sem localStorage, o id vale enquanto a página estiver aberta
let sessionDeviceId: string | null = null;

/**
 * Id aleatório do aparelho, guardado no navegador. Não identifica a pessoa:
 * o backend guarda só um hash dele, para barrar duas avaliações da mesma
 * refeição pelo mesmo aparelho. Sem localStorage (aba anônima, bloqueio),
 * gera um id por sessão — a avaliação continua funcionando. (Antes gerava um
 * id novo a cada chamada: reenviar a mesma refeição não era barrado.)
 */
export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const created = randomId();
    localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    sessionDeviceId ??= randomId();
    return sessionDeviceId;
  }
}

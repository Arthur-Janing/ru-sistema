import type {
  AnswerValue,
  Meal,
  Question,
  ReportTreatmentStatus,
  ScaleValue,
  YesNoValue,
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

export const SCALE_OPTIONS: { value: ScaleValue; label: string }[] = [
  { value: 'otimo', label: 'Ótimo' },
  { value: 'bom', label: 'Bom' },
  { value: 'regular', label: 'Regular' },
  { value: 'ruim', label: 'Ruim' },
  { value: 'pessimo', label: 'Péssimo' },
];

export const YES_NO_OPTIONS: { value: YesNoValue; label: string }[] = [
  { value: 'sim', label: 'Sim' },
  { value: 'nao', label: 'Não' },
];

export const ANSWER_LABELS: Record<AnswerValue, string> = {
  otimo: 'Ótimo',
  bom: 'Bom',
  regular: 'Regular',
  ruim: 'Ruim',
  pessimo: 'Péssimo',
  sim: 'Sim',
  nao: 'Não',
};

export function isNegativeAnswer(
  question: Pick<Question, 'kind' | 'negative_answer'>,
  value: AnswerValue | undefined
): boolean {
  if (!value) return false;
  return question.kind === 'escala'
    ? value === 'ruim' || value === 'pessimo'
    : value === question.negative_answer;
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

// ---------- Identificação anônima do aparelho ----------

const DEVICE_KEY = 'ru_sistema_device_id';

function randomId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Id aleatório do aparelho, guardado no navegador. Não identifica a pessoa:
 * o backend guarda só um hash dele, para barrar duas avaliações da mesma
 * refeição pelo mesmo aparelho. Sem localStorage (aba anônima, bloqueio),
 * gera um id por sessão — a avaliação continua funcionando.
 */
export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const created = randomId();
    localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    return randomId();
  }
}

import { Meal } from '../types/menu';
import {
  AnsweredOption,
  AnswerOption,
  BreakdownStats,
  CommentKind,
  DishReport,
  EvaluationFilters,
  EvaluationReport,
  EvaluationRow,
  MealSlotReport,
  MenuDish,
  NormalizedAnswer,
  Question,
  QuestionFacts,
  QuestionReport,
  ReportFacts,
  Scale,
  SlotFacts,
} from '../types/evaluation';
import { parseAttachments, ParsedAttachment } from '../utils/attachments';
import { addDays, todayInRuTimeZone } from '../utils/dates';
import { isValidDate, isValidMeal } from '../utils/validation';

// Regras de negócio da avaliação por dimensões, em funções puras (sem I/O)
// para poderem ser testadas direto — evaluations.service.ts busca os dados
// no Supabase e delega para cá.

export const COMMENT_MAX = 1000;
export const DETAIL_MAX = 500;
// denúncia precisa de uma descrição mínima: só a foto não diz o que aconteceu
export const REPORT_MIN = 10;

// Faixa de pontuação de um tipo de resposta (menor e maior score). Sem
// opções (não deveria acontecer) cai em 0–1 para não dividir por zero.
export function scaleOf(options: { score: number }[]): Scale {
  if (options.length === 0) return { min: 0, max: 1 };
  const scores = options.map((o) => o.score);
  return { min: Math.min(...scores), max: Math.max(...scores) };
}

// Tipo "graduado" (escala com mais de 1 ponto de faixa, ex.: 1–5) vs.
// binário/fração (Sim/Não, 0–1) — decide o fallback da pergunta foco.
function isGraded(question: Question) {
  const scale = scaleOf(question.answer_type.options);
  return scale.max - scale.min > 1;
}

export function optionOf(question: Question, optionId: string): AnswerOption | undefined {
  return question.answer_type.options.find((o) => o.id === optionId);
}

// Opção de uma resposta gravada: a que veio embutida (a que valia quando a
// pessoa respondeu), senão a opção atual da pergunta com aquele id.
function answeredOption(
  question: Question,
  answer: EvaluationRow['evaluation_answers'][number]
): AnsweredOption | null {
  return answer.option ?? optionOf(question, answer.option_id) ?? null;
}

export function isNegativeAnswer(question: Question, optionId: string) {
  return optionOf(question, optionId)?.negative === true;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) return undefined; // inválido
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export interface ValidSubmission {
  mealDate: string;
  meal: Meal;
  comment: string | null;
  commentKind: CommentKind | null;
  attachments: ParsedAttachment[];
  deviceId: string;
  answers: NormalizedAnswer[];
}

type Result = { ok: true; value: ValidSubmission } | { ok: false; error: string };

/**
 * Valida o body de POST /evaluations contra as perguntas ATIVAS (com seus
 * motivos ativos) e a janela retroativa. Regras:
 * - a refeição avaliada (data + tipo) está entre hoje - retroDays e hoje;
 * - toda pergunta obrigatória foi respondida, e ao menos uma resposta existe;
 * - resposta negativa (Ruim/Péssimo, ou a resposta negativa de um Sim/Não)
 *   exige pelo menos um motivo, se a pergunta tiver motivos cadastrados;
 * - motivos e detalhe só são guardados em resposta negativa;
 * - o texto final é um comentário (padrão) ou uma denúncia; denúncia exige
 *   descrição de pelo menos REPORT_MIN caracteres; até 3 imagens em qualquer
 *   um dos dois (ver utils/attachments.ts).
 */
export function validateSubmission(
  body: unknown,
  ctx: { questions: Question[]; today: string; retroDays: number }
): Result {
  const input = (body ?? {}) as Record<string, unknown>;
  const fail = (error: string): Result => ({ ok: false, error });

  if (!isValidDate(input.mealDate)) {
    return fail('mealDate é obrigatório no formato YYYY-MM-DD');
  }
  if (!isValidMeal(input.meal)) {
    return fail("meal é obrigatório e deve ser 'cafe', 'almoco' ou 'jantar'");
  }

  const earliest = addDays(ctx.today, -ctx.retroDays);
  if (input.mealDate > ctx.today) {
    return fail('Não é possível avaliar uma refeição de data futura');
  }
  if (input.mealDate < earliest) {
    return fail(`Só é possível avaliar refeições dos últimos ${ctx.retroDays} dia(s)`);
  }

  if (
    typeof input.deviceId !== 'string' ||
    input.deviceId.length < 8 ||
    input.deviceId.length > 100
  ) {
    return fail('deviceId é obrigatório');
  }

  const comment = optionalText(input.comment, COMMENT_MAX);
  if (comment === undefined) {
    return fail(`comment deve ser um texto de até ${COMMENT_MAX} caracteres`);
  }

  if (
    input.commentKind !== undefined &&
    input.commentKind !== null &&
    input.commentKind !== 'comentario' &&
    input.commentKind !== 'denuncia'
  ) {
    return fail("commentKind deve ser 'comentario' ou 'denuncia'");
  }

  const attachments = parseAttachments(input.attachments);
  if (!attachments.ok) {
    return fail(attachments.error);
  }

  const isReport = input.commentKind === 'denuncia';
  if (isReport && (comment ?? '').length < REPORT_MIN) {
    return fail(`Descreva a denúncia (pelo menos ${REPORT_MIN} caracteres)`);
  }
  // sem texto nem imagem não há comentário nem denúncia para classificar
  const hasText = comment !== null || attachments.value.length > 0;
  const commentKind: CommentKind | null = hasText ? (isReport ? 'denuncia' : 'comentario') : null;

  if (!Array.isArray(input.answers) || input.answers.length === 0) {
    return fail('Responda pelo menos uma pergunta');
  }

  const questionsById = new Map(ctx.questions.map((q) => [q.id, q]));
  const answers: NormalizedAnswer[] = [];
  const seen = new Set<string>();

  for (const raw of input.answers as Record<string, unknown>[]) {
    const question =
      typeof raw?.questionId === 'string' ? questionsById.get(raw.questionId) : undefined;
    if (!question) {
      return fail('Pergunta inexistente ou desativada');
    }
    if (seen.has(question.id)) {
      return fail(`Pergunta respondida mais de uma vez: ${question.dimension}`);
    }
    seen.add(question.id);

    // as perguntas do formulário vêm só com as opções ativas do tipo
    const option = typeof raw.optionId === 'string' ? optionOf(question, raw.optionId) : undefined;
    if (!option) {
      return fail(`Resposta inválida para "${question.dimension}"`);
    }

    const negative = option.negative;
    let reasonIds: string[] = [];
    let detail: string | null = null;

    if (negative) {
      const activeReasons = new Set(question.reasons.map((r) => r.id));
      const rawReasons = raw.reasonIds ?? [];
      if (!Array.isArray(rawReasons) || rawReasons.some((id) => !activeReasons.has(id as string))) {
        return fail(`Motivo inválido para "${question.dimension}"`);
      }
      reasonIds = [...new Set(rawReasons as string[])];

      if (activeReasons.size > 0 && reasonIds.length === 0) {
        return fail(`Informe o que aconteceu em "${question.dimension}"`);
      }

      const parsedDetail = optionalText(raw.detail, DETAIL_MAX);
      if (parsedDetail === undefined) {
        return fail(`O detalhe de "${question.dimension}" deve ter até ${DETAIL_MAX} caracteres`);
      }
      detail = parsedDetail;
    }

    answers.push({ question_id: question.id, option_id: option.id, detail, reason_ids: reasonIds });
  }

  const missing = ctx.questions.find((q) => q.required && !seen.has(q.id));
  if (missing) {
    return fail(`Responda a pergunta obrigatória: ${missing.dimension}`);
  }

  return {
    ok: true,
    value: {
      mealDate: input.mealDate,
      meal: input.meal,
      comment,
      commentKind,
      attachments: attachments.value,
      deviceId: input.deviceId,
      answers,
    },
  };
}

// Mantém só as avaliações que batem com os filtros de pergunta/motivo
// (período e refeição já são filtrados na consulta ao banco).
export function filterEvaluations(rows: EvaluationRow[], filters: EvaluationFilters) {
  return rows.filter((row) => {
    if (
      filters.questionId &&
      !row.evaluation_answers.some((a) => a.question_id === filters.questionId)
    ) {
      return false;
    }
    if (
      filters.reasonId &&
      !row.evaluation_answers.some((a) =>
        a.evaluation_answer_reasons.some((r) => r.reason_id === filters.reasonId)
      )
    ) {
      return false;
    }
    return true;
  });
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

// Score de uma pontuação numa escala única de 0 a 100: a posição da
// pontuação na faixa do tipo de resposta (Péssimo 1 → 0, Ótimo 5 → 100;
// Não 0 → 0, Sim 1 → 100). Comparável entre dimensões e com a meta.
export function scoreOf(scale: Scale, score: number): number {
  const range = scale.max - scale.min;
  if (range <= 0) return 100;
  return Math.min(100, Math.max(0, ((score - scale.min) / range) * 100));
}

// Índice de satisfação de UMA avaliação: média dos scores das perguntas
// respondidas, cada um pela opção que valia quando a pessoa respondeu.
// Agregado em qualquer recorte (dia, semana, refeição, prato) sempre do
// mesmo jeito: média dos índices das avaliações.
export function evaluationIndex(row: EvaluationRow, questionsById: Map<string, Question>) {
  let sum = 0;
  let n = 0;
  for (const answer of row.evaluation_answers) {
    const question = questionsById.get(answer.question_id);
    const option = question && answeredOption(question, answer);
    if (!question || !option) continue;
    sum += scoreOf(scaleOf(question.answer_type.options), option.score);
    n += 1;
  }
  return n > 0 ? sum / n : null;
}

// Acumulador de um recorte (refeição, dia da semana, prato) para uma
// pergunta foco + o índice — vira BreakdownStats no fim. A pontuação e a
// negativa vêm da opção escolhida (score/negative), seja qual for o tipo.
interface Accumulator {
  evaluations: number;
  answered: number;
  sum: number;
  negatives: number;
  indexSum: number;
  indexN: number;
}

function newAccumulator(): Accumulator {
  return { evaluations: 0, answered: 0, sum: 0, negatives: 0, indexSum: 0, indexN: 0 };
}

function toStats({
  evaluations,
  answered,
  sum,
  negatives,
  indexSum,
  indexN,
}: Accumulator): BreakdownStats {
  return {
    evaluations,
    answered,
    average: answered > 0 ? round2(sum / answered) : null,
    negatives,
    index: indexN > 0 ? round1(indexSum / indexN) : null,
  };
}

// Correlação de Pearson entre dois vetores do mesmo tamanho; null quando
// um deles não varia (todo mundo respondeu igual) ou a amostra é pequena.
const MIN_CORRELATION_PAIRS = 10;

export function correlation(xs: number[], ys: number[]): number | null {
  if (xs.length < MIN_CORRELATION_PAIRS) return null;
  const r = pearson(xs, ys);
  return r === null ? null : round2(r);
}

// Pearson sem arredondar nem exigir amostra mínima — o que a RPC devolve
// (corr() do Postgres, que também dá null quando um lado não varia).
function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

// Segunda-feira da semana da data (semana de segunda a domingo).
export function weekStartOf(isoDate: string) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

// Meta padrão do índice (0–100) quando o admin ainda não definiu uma:
// 75 = "Bom" em média.
export const DEFAULT_SATISFACTION_TARGET = 75;
// Prazo-alvo para resolver uma denúncia (RF08), em dias.
export const REPORT_SLA_DAYS = 7;
// Mínimo de avaliações para uma refeição entrar na lista de críticas.
const MIN_SLOT_EVALUATIONS = 3;
const CRITICAL_MEALS_LIMIT = 5;

export interface ReportOptions {
  target?: number;
  now?: Date;
}

// Pergunta que resume os recortes: a do filtro de indicador, senão a
// "experiência geral" (obrigatória no formulário), senão a primeira de
// escala ativa.
export function focusQuestion(questions: Question[], filters: EvaluationFilters): Question | null {
  return (
    questions.find((q) => q.id === filters.questionId) ??
    questions.find((q) => q.code === 'experiencia_geral' && q.active) ??
    questions.find((q) => q.active && isGraded(q)) ??
    questions.find((q) => q.active) ??
    null
  );
}

// 0 = domingo … 6 = sábado, pela data da refeição (sem fuso: a data já é
// o dia do calendário do RU).
export function weekdayOf(isoDate: string) {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

// Agrupa pratos iguais escritos com variações de caixa/espaço ("Frango
// assado" e "frango assado  " são o mesmo prato no quadro).
export function dishKey(mainDish: string) {
  return mainDish.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}

// Perguntas que o relatório usa: a foco dos recortes, a do ranking de pratos
// e a experiência geral (base da importância de cada dimensão). A mesma
// escolha vale para a RPC (parâmetros) e para factsFromRows.
export function reportQuestions(questions: Question[], filters: EvaluationFilters) {
  const focus = focusQuestion(questions, filters);
  const overall = questions.find((q) => q.code === 'experiencia_geral') ?? null;
  // ranking dos pratos pela pergunta "comida" quando o admin não escolheu um
  // indicador — é ela que fala do prato; os demais recortes seguem o foco
  const dish =
    (filters.questionId ? null : questions.find((q) => q.code === 'comida' && q.active)) ?? focus;
  return { focus, overall, dish };
}

function emptyAccumulatorFacts() {
  return { answered: 0, sum: 0, negatives: 0 };
}

function addAnswer(
  acc: { answered: number; sum: number; negatives: number },
  question: Question | null,
  row: EvaluationRow
) {
  if (!question) return;
  const answer = row.evaluation_answers.find((a) => a.question_id === question.id);
  const option = answer && answeredOption(question, answer);
  if (!option) return;
  acc.answered += 1;
  acc.sum += option.score;
  if (option.negative) acc.negatives += 1;
}

// Motivo mais citado; empate decidido pelo rótulo (o mesmo critério do
// "order by n desc, label" da RPC).
function topOf(counts: Map<string, number>): { label: string; count: number } | null {
  let top: { label: string; count: number } | null = null;
  for (const [label, count] of counts) {
    if (!top || count > top.count || (count === top.count && label < top.label)) {
      top = { label, count };
    }
  }
  return top;
}

/**
 * Referência executável da RPC evaluation_report_facts (sql/024): as mesmas
 * somas e contagens, calculadas sobre as linhas em JS. Os testes de regra do
 * relatório passam por aqui (buildReport); em produção o banco agrega.
 */
export function factsFromRows(
  rows: EvaluationRow[],
  questions: Question[],
  filters: EvaluationFilters,
  now: Date = new Date()
): ReportFacts {
  const { focus, overall, dish } = reportQuestions(questions, filters);
  const questionsById = new Map(questions.map((q) => [q.id, q]));
  const reasonLabels = new Map(questions.flatMap((q) => q.reasons.map((r) => [r.id, r.label])));
  const overallScale = overall ? scaleOf(overall.answer_type.options) : null;

  const facts: ReportFacts = {
    total: rows.length,
    withComment: 0,
    answersTotal: 0,
    withAttachments: 0,
    attachments: 0,
    sameDay: 0,
    indexSum: 0,
    indexN: 0,
    treatment: {
      reports: 0,
      recebida: 0,
      em_apuracao: 0,
      resolvida: 0,
      withAttachments: 0,
      resolutionCount: 0,
      resolutionDaysSum: 0,
      resolvedWithinSla: 0,
      open: 0,
      openOverSla: 0,
      oldestOpenDays: null,
    },
    slots: [],
    questions: [],
    dayQuestions: [],
  };
  const slots = new Map<string, SlotFacts & { reasons: Map<string, number> }>();
  const byQuestion = new Map<
    string,
    {
      options: Map<string, QuestionFacts['options'][number]>;
      reasons: Map<string, number>;
      xs: number[];
      ys: number[];
    }
  >();
  const dayQuestions = new Map<string, ReportFacts['dayQuestions'][number]>();

  for (const row of rows) {
    if (row.comment) facts.withComment += 1;
    const attachmentCount = row.evaluation_attachments?.length ?? 0;
    if (attachmentCount > 0) {
      facts.withAttachments += 1;
      facts.attachments += attachmentCount;
    }
    if (todayInRuTimeZone(new Date(row.created_at)) === row.meal_date) facts.sameDay += 1;
    facts.answersTotal += row.evaluation_answers.length;

    if (row.comment_kind === 'denuncia') {
      const t = facts.treatment;
      t.reports += 1;
      const status = row.treatment_status ?? 'recebida';
      t[status] += 1;
      if (attachmentCount > 0) t.withAttachments += 1;
      if (status === 'resolvida') {
        // report_resolved_at (sql/019) é a hora em que virou "resolvida";
        // treatment_updated_at muda se alguém anotar algo depois
        const resolvedAt = row.report_resolved_at ?? row.treatment_updated_at;
        if (resolvedAt) {
          const elapsedDays =
            (new Date(resolvedAt).getTime() - new Date(row.created_at).getTime()) / 86_400_000;
          if (Number.isFinite(elapsedDays) && elapsedDays >= 0) {
            t.resolutionDaysSum += elapsedDays;
            t.resolutionCount += 1;
            if (elapsedDays <= REPORT_SLA_DAYS) t.resolvedWithinSla += 1;
          }
        }
      } else {
        t.open += 1;
        const ageDays = (now.getTime() - new Date(row.created_at).getTime()) / 86_400_000;
        if (Number.isFinite(ageDays)) {
          if (ageDays > REPORT_SLA_DAYS) t.openOverSla += 1;
          if (t.oldestOpenDays === null || ageDays > t.oldestOpenDays) t.oldestOpenDays = ageDays;
        }
      }
    }

    const index = evaluationIndex(row, questionsById);
    if (index !== null) {
      facts.indexSum += index;
      facts.indexN += 1;
    }

    const slotKey = `${row.meal_date}|${row.meal}`;
    const slot = slots.get(slotKey) ?? {
      date: row.meal_date,
      meal: row.meal,
      evaluations: 0,
      indexSum: 0,
      indexN: 0,
      focus: emptyAccumulatorFacts(),
      dish: emptyAccumulatorFacts(),
      topReason: null,
      reasons: new Map<string, number>(),
    };
    slot.evaluations += 1;
    if (index !== null) {
      slot.indexSum += index;
      slot.indexN += 1;
    }
    addAnswer(slot.focus, focus, row);
    addAnswer(slot.dish, dish, row);
    slots.set(slotKey, slot);

    const overallAnswer = overall
      ? row.evaluation_answers.find((a) => a.question_id === overall.id)
      : undefined;
    const overallOption = overall && overallAnswer ? answeredOption(overall, overallAnswer) : null;

    for (const answer of row.evaluation_answers) {
      const question = questionsById.get(answer.question_id);
      const option = question && answeredOption(question, answer);
      if (!question || !option) continue;

      const q = byQuestion.get(question.id) ?? {
        options: new Map(),
        reasons: new Map(),
        xs: [] as number[],
        ys: [] as number[],
      };
      const chosen = q.options.get(option.id) ?? { ...option, count: 0, sum: 0 };
      chosen.count += 1;
      chosen.sum += option.score;
      q.options.set(option.id, chosen);

      if (option.negative) {
        for (const { reason_id } of answer.evaluation_answer_reasons) {
          if (question.reasons.some((r) => r.id === reason_id)) {
            q.reasons.set(reason_id, (q.reasons.get(reason_id) ?? 0) + 1);
          }
          const label = reasonLabels.get(reason_id);
          if (label) slot.reasons.set(label, (slot.reasons.get(label) ?? 0) + 1);
        }
      }

      const dayKey = `${row.meal_date}|${question.id}`;
      const day = dayQuestions.get(dayKey) ?? {
        date: row.meal_date,
        questionId: question.id,
        sum: 0,
        n: 0,
      };
      day.sum += option.score;
      day.n += 1;
      dayQuestions.set(dayKey, day);

      if (overall && overallOption && overallScale && question.id !== overall.id) {
        q.xs.push(scoreOf(scaleOf(question.answer_type.options), option.score));
        q.ys.push(scoreOf(overallScale, overallOption.score));
      }
      byQuestion.set(question.id, q);
    }
  }

  facts.slots = [...slots.values()].map(({ reasons, ...slot }) => ({
    ...slot,
    topReason: topOf(reasons),
  }));
  facts.questions = [...byQuestion.entries()].map(([questionId, q]) => ({
    questionId,
    options: [...q.options.values()],
    reasons: [...q.reasons.entries()].map(([id, count]) => ({ id, count })),
    pairs: q.xs.length,
    correlation: pearson(q.xs, q.ys),
  }));
  facts.dayQuestions = [...dayQuestions.values()];
  return facts;
}

// Soma um grupo (refeição) dos fatos num recorte; "part" escolhe a
// pergunta: a foco dos recortes ou a do ranking de pratos.
function addSlot(acc: Accumulator, slot: SlotFacts, part: 'focus' | 'dish') {
  acc.evaluations += slot.evaluations;
  acc.indexSum += slot.indexSum;
  acc.indexN += slot.indexN;
  acc.answered += slot[part].answered;
  acc.sum += slot[part].sum;
  acc.negatives += slot[part].negatives;
}

type SumsByQuestion = Map<string, { sum: number; n: number }>;

function averagesOf(sums: SumsByQuestion | undefined) {
  return Object.fromEntries(
    [...(sums ?? new Map()).entries()].map(([questionId, { sum, n }]) => [
      questionId,
      round2(sum / n),
    ])
  );
}

/**
 * RF09/RF11 — monta o relatório a partir das somas e contagens (da RPC
 * evaluation_report_facts ou de factsFromRows): por pergunta (contagem por
 * resposta, média, negativas e recorrência de cada motivo), por dia, por
 * semana, por refeição, por dia da semana e por prato do cardápio (menu),
 * além do andamento das denúncias e de medidas de participação. Perguntas
 * desativadas entram só se tiverem resposta no período.
 */
export function finalizeReport(
  facts: ReportFacts,
  questions: Question[],
  filters: EvaluationFilters,
  menu: MenuDish[] = [],
  options: ReportOptions = {}
): EvaluationReport {
  const target = options.target ?? DEFAULT_SATISFACTION_TARGET;
  const { focus, dish: dishQuestion } = reportQuestions(questions, filters);

  const dishes = new Map<string, { mainDish: string; servings: number; acc: Accumulator }>();
  const dishByMealSlot = new Map<string, string>();
  for (const entry of menu) {
    if (filters.meal && entry.meal !== filters.meal) continue;
    const key = dishKey(entry.main_dish);
    if (!key) continue;
    const dish = dishes.get(key) ?? {
      mainDish: entry.main_dish.trim(),
      servings: 0,
      acc: newAccumulator(),
    };
    dish.servings += 1;
    dishes.set(key, dish);
    dishByMealSlot.set(`${entry.date}|${entry.meal}`, key);
  }

  const byMeal = new Map<string, Accumulator>();
  const byWeekday = new Map<number, { total: Accumulator; meals: Map<string, Accumulator> }>();
  const days = new Map<string, Accumulator>();
  const weeks = new Map<string, Accumulator>();

  for (const slot of facts.slots) {
    const mealAcc = byMeal.get(slot.meal) ?? newAccumulator();
    addSlot(mealAcc, slot, 'focus');
    byMeal.set(slot.meal, mealAcc);

    const weekday = weekdayOf(slot.date);
    const weekdayAcc = byWeekday.get(weekday) ?? { total: newAccumulator(), meals: new Map() };
    addSlot(weekdayAcc.total, slot, 'focus');
    const weekdayMealAcc = weekdayAcc.meals.get(slot.meal) ?? newAccumulator();
    addSlot(weekdayMealAcc, slot, 'focus');
    weekdayAcc.meals.set(slot.meal, weekdayMealAcc);
    byWeekday.set(weekday, weekdayAcc);

    const dish = dishes.get(dishByMealSlot.get(`${slot.date}|${slot.meal}`) ?? '');
    if (dish) addSlot(dish.acc, slot, 'dish');

    const day = days.get(slot.date) ?? newAccumulator();
    addSlot(day, slot, 'focus');
    days.set(slot.date, day);

    const weekKey = weekStartOf(slot.date);
    const week = weeks.get(weekKey) ?? newAccumulator();
    addSlot(week, slot, 'focus');
    weeks.set(weekKey, week);
  }

  const daySums = new Map<string, SumsByQuestion>();
  const weekSums = new Map<string, SumsByQuestion>();
  for (const { date, questionId, sum, n } of facts.dayQuestions) {
    for (const [map, key] of [
      [daySums, date],
      [weekSums, weekStartOf(date)],
    ] as const) {
      const sums = map.get(key) ?? new Map();
      const acc = sums.get(questionId) ?? { sum: 0, n: 0 };
      acc.sum += sum;
      acc.n += n;
      sums.set(questionId, acc);
      map.set(key, sums);
    }
  }

  const daily = [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => ({
      date,
      evaluations: d.evaluations,
      index: d.indexN > 0 ? round1(d.indexSum / d.indexN) : null,
      averages: averagesOf(daySums.get(date)),
    }));

  const weekly = [...weeks.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, w]) => ({
      weekStart,
      evaluations: w.evaluations,
      index: w.indexN > 0 ? round1(w.indexSum / w.indexN) : null,
      averages: averagesOf(weekSums.get(weekStart)),
    }));

  const criticalMeals: MealSlotReport[] = facts.slots
    .filter((s) => s.evaluations >= MIN_SLOT_EVALUATIONS && s.indexN > 0)
    .map((s) => {
      const dishKeyOfSlot = dishByMealSlot.get(`${s.date}|${s.meal}`);
      return {
        date: s.date,
        meal: s.meal,
        evaluations: s.evaluations,
        index: round1(s.indexSum / s.indexN),
        topReason: s.topReason,
        mainDish: dishKeyOfSlot ? (dishes.get(dishKeyOfSlot)?.mainDish ?? null) : null,
      };
    })
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0) || b.evaluations - a.evaluations)
    .slice(0, CRITICAL_MEALS_LIMIT);

  const factsByQuestion = new Map(facts.questions.map((q) => [q.questionId, q]));
  const questionList: QuestionReport[] = questions
    .map((q) => {
      const qf = factsByQuestion.get(q.id);
      const scale = scaleOf(q.answer_type.options);
      const toReportOption = ({ id, value, label, score, negative }: AnsweredOption) => ({
        id,
        value,
        label,
        score,
        negative,
      });
      const current = q.answer_type.options.map(toReportOption);
      // opção de um tipo anterior da pergunta: entra na lista para a
      // distribuição mostrar o rótulo certo
      const previousType = (qf?.options ?? [])
        .filter((o) => !current.some((c) => c.id === o.id))
        .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label, 'pt-BR'))
        .map(toReportOption);
      const allOptions = [...current, ...previousType];

      const counts: Record<string, number> = {};
      let answered = 0;
      let sum = 0;
      let negatives = 0;
      for (const o of qf?.options ?? []) {
        counts[o.id] = o.count;
        answered += o.count;
        sum += o.sum;
        if (o.negative) negatives += o.count;
      }
      const reasonCounts = new Map((qf?.reasons ?? []).map((r) => [r.id, r.count]));
      const average = answered > 0 ? round2(sum / answered) : null;
      // "satisfeitos": opções não negativas do quarto de cima da faixa
      // (Ótimo + Bom numa escala 1–5; Sim num Sim/Não)
      const positives = allOptions
        .filter((o) => !o.negative && scoreOf(scale, o.score) >= 75)
        .reduce((acc, o) => acc + (counts[o.id] ?? 0), 0);

      return {
        id: q.id,
        code: q.code,
        dimension: q.dimension,
        prompt: q.prompt,
        answerTypeName: q.answer_type.name,
        scale,
        options: allOptions,
        active: q.active,
        answered,
        counts,
        average,
        score: average === null ? null : round1(scoreOf(scale, average)),
        positives,
        negatives,
        importance:
          qf && qf.pairs >= MIN_CORRELATION_PAIRS && qf.correlation !== null
            ? round2(qf.correlation)
            : null,
        reasons: q.reasons
          .map((r) => ({ id: r.id, label: r.label, count: reasonCounts.get(r.id) ?? 0 }))
          .filter((r) => r.count > 0)
          .sort((a, b) => b.count - a.count),
      };
    })
    .filter((q) => q.active || q.answered > 0);

  const mealOrder: string[] = ['cafe', 'almoco', 'jantar'];
  const dishItems: DishReport[] = [...dishes.values()]
    .filter((d) => d.acc.evaluations > 0)
    .map((d) => ({ mainDish: d.mainDish, servings: d.servings, ...toStats(d.acc) }))
    .sort(
      (a, b) =>
        (b.average ?? -1) - (a.average ?? -1) ||
        b.answered - a.answered ||
        a.mainDish.localeCompare(b.mainDish, 'pt-BR')
    );

  const t = facts.treatment;
  return {
    filters,
    totalEvaluations: facts.total,
    withComment: facts.withComment,
    reports: t.reports,
    reportsOpen: t.open,
    questions: questionList,
    index: {
      score: facts.indexN > 0 ? round1(facts.indexSum / facts.indexN) : null,
      target,
      sampleSize: facts.indexN,
    },
    daily,
    weekly,
    criticalMeals,
    focusQuestionId: focus?.id ?? null,
    byMeal: [...byMeal.entries()]
      .sort(([a], [b]) => mealOrder.indexOf(a) - mealOrder.indexOf(b))
      .map(([meal, acc]) => ({ meal: meal as Meal, ...toStats(acc) })),
    byWeekday: [...byWeekday.entries()]
      .sort(([a], [b]) => a - b)
      .map(([weekday, { total, meals }]) => ({
        weekday,
        ...toStats(total),
        meals: Object.fromEntries([...meals.entries()].map(([meal, acc]) => [meal, toStats(acc)])),
      })),
    dishes: { questionId: dishQuestion?.id ?? null, items: dishItems },
    treatment: {
      recebida: t.recebida,
      em_apuracao: t.em_apuracao,
      resolvida: t.resolvida,
      averageResolutionDays:
        t.resolutionCount > 0 ? round1(t.resolutionDaysSum / t.resolutionCount) : null,
      resolvedWithin7Days: t.resolvedWithinSla,
      openOver7Days: t.openOverSla,
      oldestOpenDays: t.oldestOpenDays === null ? null : Math.floor(t.oldestOpenDays),
      withAttachments: t.withAttachments,
    },
    participation: {
      withAttachments: facts.withAttachments,
      attachments: facts.attachments,
      sameDay: facts.sameDay,
      answersPerEvaluation: facts.total > 0 ? round2(facts.answersTotal / facts.total) : null,
    },
  };
}

// Relatório direto das linhas (testes e referência): as mesmas regras do
// caminho de produção, que agrega no banco (evaluations.service, getReport).
export function buildReport(
  rows: EvaluationRow[],
  questions: Question[],
  filters: EvaluationFilters,
  menu: MenuDish[] = [],
  options: ReportOptions = {}
): EvaluationReport {
  const facts = factsFromRows(rows, questions, filters, options.now ?? new Date());
  return finalizeReport(facts, questions, filters, menu, options);
}

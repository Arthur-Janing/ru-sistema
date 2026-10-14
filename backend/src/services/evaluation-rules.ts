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
  QuestionReport,
  Scale,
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

function accumulate(
  acc: Accumulator,
  question: Question | null,
  row: EvaluationRow,
  index: number | null
) {
  acc.evaluations += 1;
  if (index !== null) {
    acc.indexSum += index;
    acc.indexN += 1;
  }
  if (!question) return;
  const answer = row.evaluation_answers.find((a) => a.question_id === question.id);
  const option = answer && answeredOption(question, answer);
  if (!option) return;
  acc.answered += 1;
  acc.sum += option.score;
  if (option.negative) acc.negatives += 1;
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
  const n = xs.length;
  if (n < MIN_CORRELATION_PAIRS) return null;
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
  return round2(sxy / Math.sqrt(sxx * syy));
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
function dishKey(mainDish: string) {
  return mainDish.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}

/**
 * RF09/RF11 — agrega as avaliações por pergunta (contagem por resposta,
 * média, negativas e recorrência de cada motivo), por dia, por refeição,
 * por dia da semana e por prato do cardápio (menu), além do andamento das
 * denúncias e de medidas de participação. Perguntas desativadas entram só
 * se tiverem resposta no período.
 */
export function buildReport(
  rows: EvaluationRow[],
  questions: Question[],
  filters: EvaluationFilters,
  menu: MenuDish[] = [],
  options: ReportOptions = {}
): EvaluationReport {
  const target = options.target ?? DEFAULT_SATISFACTION_TARGET;
  const now = options.now ?? new Date();
  const focus = focusQuestion(questions, filters);
  const overall = questions.find((q) => q.code === 'experiencia_geral') ?? null;
  // ranking dos pratos pela pergunta "comida" quando o admin não escolheu um
  // indicador — é ela que fala do prato; os demais recortes seguem o foco
  const dishQuestion =
    (filters.questionId ? null : questions.find((q) => q.code === 'comida' && q.active)) ?? focus;

  const byMeal = new Map<string, Accumulator>();
  const byWeekday = new Map<number, { total: Accumulator; meals: Map<string, Accumulator> }>();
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

  const treatment = {
    recebida: 0,
    em_apuracao: 0,
    resolvida: 0,
    resolvedWithin7Days: 0,
    openOver7Days: 0,
    withAttachments: 0,
  };
  let resolutionDaysSum = 0;
  let resolutionCount = 0;
  let oldestOpenDays: number | null = null;
  const participation = { withAttachments: 0, attachments: 0, sameDay: 0 };
  let answersTotal = 0;
  let indexSum = 0;
  let indexN = 0;
  // pares (score da dimensão, score da experiência geral) para a importância
  const pairs = new Map<string, { xs: number[]; ys: number[] }>();
  const weeks = new Map<
    string,
    {
      evaluations: number;
      indexSum: number;
      indexN: number;
      sums: Map<string, { sum: number; n: number }>;
    }
  >();
  const slots = new Map<
    string,
    {
      date: string;
      meal: EvaluationRow['meal'];
      evaluations: number;
      indexSum: number;
      indexN: number;
      reasons: Map<string, number>;
    }
  >();
  const reasonLabels = new Map(questions.flatMap((q) => q.reasons.map((r) => [r.id, r.label])));

  const questionReports = new Map<string, QuestionReport & { sum: number }>();

  for (const q of questions) {
    questionReports.set(q.id, {
      id: q.id,
      code: q.code,
      dimension: q.dimension,
      prompt: q.prompt,
      answerTypeName: q.answer_type.name,
      scale: scaleOf(q.answer_type.options),
      options: q.answer_type.options.map(({ id, value, label, score, negative }) => ({
        id,
        value,
        label,
        score,
        negative,
      })),
      active: q.active,
      answered: 0,
      counts: {},
      average: null,
      score: null,
      positives: 0,
      negatives: 0,
      importance: null,
      reasons: q.reasons.map((r) => ({ id: r.id, label: r.label, count: 0 })),
      sum: 0,
    });
  }

  const questionsById = new Map(questions.map((q) => [q.id, q]));
  const days = new Map<
    string,
    {
      evaluations: number;
      indexSum: number;
      indexN: number;
      sums: Map<string, { sum: number; n: number }>;
    }
  >();
  let withComment = 0;
  let reports = 0;
  // RF08 — denúncias ainda não resolvidas (sem situação gravada = recebida)
  let reportsOpen = 0;

  for (const row of rows) {
    if (row.comment) withComment += 1;
    const attachmentCount = row.evaluation_attachments?.length ?? 0;
    if (attachmentCount > 0) {
      participation.withAttachments += 1;
      participation.attachments += attachmentCount;
    }
    if (todayInRuTimeZone(new Date(row.created_at)) === row.meal_date) participation.sameDay += 1;
    answersTotal += row.evaluation_answers.length;

    if (row.comment_kind === 'denuncia') {
      reports += 1;
      const status = row.treatment_status ?? 'recebida';
      treatment[status] += 1;
      if (attachmentCount > 0) treatment.withAttachments += 1;
      if (status === 'resolvida') {
        // report_resolved_at (sql/019) é a hora em que virou "resolvida";
        // treatment_updated_at muda se alguém anotar algo depois
        const resolvedAt = row.report_resolved_at ?? row.treatment_updated_at;
        if (resolvedAt) {
          const elapsedDays =
            (new Date(resolvedAt).getTime() - new Date(row.created_at).getTime()) / 86_400_000;
          if (Number.isFinite(elapsedDays) && elapsedDays >= 0) {
            resolutionDaysSum += elapsedDays;
            resolutionCount += 1;
            if (elapsedDays <= REPORT_SLA_DAYS) treatment.resolvedWithin7Days += 1;
          }
        }
      } else {
        reportsOpen += 1;
        const ageDays = (now.getTime() - new Date(row.created_at).getTime()) / 86_400_000;
        if (Number.isFinite(ageDays)) {
          if (ageDays > REPORT_SLA_DAYS) treatment.openOver7Days += 1;
          if (oldestOpenDays === null || ageDays > oldestOpenDays) oldestOpenDays = ageDays;
        }
      }
    }

    const index = evaluationIndex(row, questionsById);
    if (index !== null) {
      indexSum += index;
      indexN += 1;
    }

    const mealAcc = byMeal.get(row.meal) ?? newAccumulator();
    accumulate(mealAcc, focus, row, index);
    byMeal.set(row.meal, mealAcc);

    const weekday = weekdayOf(row.meal_date);
    const weekdayAcc = byWeekday.get(weekday) ?? { total: newAccumulator(), meals: new Map() };
    accumulate(weekdayAcc.total, focus, row, index);
    const weekdayMealAcc = weekdayAcc.meals.get(row.meal) ?? newAccumulator();
    accumulate(weekdayMealAcc, focus, row, index);
    weekdayAcc.meals.set(row.meal, weekdayMealAcc);
    byWeekday.set(weekday, weekdayAcc);

    const slotKey = `${row.meal_date}|${row.meal}`;
    const dish = dishes.get(dishByMealSlot.get(slotKey) ?? '');
    if (dish) accumulate(dish.acc, dishQuestion, row, index);

    const slot = slots.get(slotKey) ?? {
      date: row.meal_date,
      meal: row.meal,
      evaluations: 0,
      indexSum: 0,
      indexN: 0,
      reasons: new Map<string, number>(),
    };
    slot.evaluations += 1;
    if (index !== null) {
      slot.indexSum += index;
      slot.indexN += 1;
    }
    slots.set(slotKey, slot);

    const day = days.get(row.meal_date) ?? {
      evaluations: 0,
      indexSum: 0,
      indexN: 0,
      sums: new Map(),
    };
    day.evaluations += 1;
    if (index !== null) {
      day.indexSum += index;
      day.indexN += 1;
    }
    days.set(row.meal_date, day);

    const weekKey = weekStartOf(row.meal_date);
    const week = weeks.get(weekKey) ?? { evaluations: 0, indexSum: 0, indexN: 0, sums: new Map() };
    week.evaluations += 1;
    if (index !== null) {
      week.indexSum += index;
      week.indexN += 1;
    }
    weeks.set(weekKey, week);

    const overallAnswer = overall
      ? row.evaluation_answers.find((a) => a.question_id === overall.id)
      : undefined;
    const overallOption = overall && overallAnswer ? answeredOption(overall, overallAnswer) : null;
    const overallScale = overall ? scaleOf(overall.answer_type.options) : null;

    for (const answer of row.evaluation_answers) {
      const question = questionsById.get(answer.question_id);
      const report = questionReports.get(answer.question_id);
      if (!question || !report) continue;
      const option = answeredOption(question, answer);
      if (!option) continue;

      // opção de um tipo anterior da pergunta: entra na lista para a
      // distribuição mostrar o rótulo certo
      if (!report.options.some((o) => o.id === option.id)) report.options.push(option);

      const score = option.score;
      report.answered += 1;
      report.counts[option.id] = (report.counts[option.id] ?? 0) + 1;
      report.sum += score;

      if (option.negative) {
        report.negatives += 1;
        for (const { reason_id } of answer.evaluation_answer_reasons) {
          const reason = report.reasons.find((r) => r.id === reason_id);
          if (reason) reason.count += 1;
          const label = reasonLabels.get(reason_id);
          if (label) slot.reasons.set(label, (slot.reasons.get(label) ?? 0) + 1);
        }
      }

      const daySum = day.sums.get(answer.question_id) ?? { sum: 0, n: 0 };
      daySum.sum += score;
      daySum.n += 1;
      day.sums.set(answer.question_id, daySum);

      const weekSum = week.sums.get(answer.question_id) ?? { sum: 0, n: 0 };
      weekSum.sum += score;
      weekSum.n += 1;
      week.sums.set(answer.question_id, weekSum);

      if (overall && overallOption && overallScale && answer.question_id !== overall.id) {
        const pair = pairs.get(answer.question_id) ?? { xs: [], ys: [] };
        pair.xs.push(scoreOf(report.scale, option.score));
        pair.ys.push(scoreOf(overallScale, overallOption.score));
        pairs.set(answer.question_id, pair);
      }
    }
  }

  const questionList = [...questionReports.values()]
    .filter((q) => q.active || q.answered > 0)
    .map(({ sum, ...q }) => {
      const average = q.answered > 0 ? round2(sum / q.answered) : null;
      const pair = pairs.get(q.id);
      // "satisfeitos": opções não negativas do quarto de cima da faixa
      // (Ótimo + Bom numa escala 1–5; Sim num Sim/Não)
      const positives = q.options
        .filter((o) => !o.negative && scoreOf(q.scale, o.score) >= 75)
        .reduce((acc, o) => acc + (q.counts[o.id] ?? 0), 0);
      return {
        ...q,
        average,
        score: average === null ? null : round1(scoreOf(q.scale, average)),
        positives,
        importance: pair ? correlation(pair.xs, pair.ys) : null,
        reasons: q.reasons.filter((r) => r.count > 0).sort((a, b) => b.count - a.count),
      };
    });

  const averagesOf = (sums: Map<string, { sum: number; n: number }>) =>
    Object.fromEntries(
      [...sums.entries()].map(([questionId, { sum, n }]) => [questionId, round2(sum / n)])
    );

  const daily = [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => ({
      date,
      evaluations: d.evaluations,
      index: d.indexN > 0 ? round1(d.indexSum / d.indexN) : null,
      averages: averagesOf(d.sums),
    }));

  const weekly = [...weeks.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, w]) => ({
      weekStart,
      evaluations: w.evaluations,
      index: w.indexN > 0 ? round1(w.indexSum / w.indexN) : null,
      averages: averagesOf(w.sums),
    }));

  const criticalMeals: MealSlotReport[] = [...slots.values()]
    .filter((s) => s.evaluations >= MIN_SLOT_EVALUATIONS && s.indexN > 0)
    .map((s) => {
      const top = [...s.reasons.entries()].sort((a, b) => b[1] - a[1])[0];
      const dishKeyOfSlot = dishByMealSlot.get(`${s.date}|${s.meal}`);
      return {
        date: s.date,
        meal: s.meal,
        evaluations: s.evaluations,
        index: round1(s.indexSum / s.indexN),
        topReason: top ? { label: top[0], count: top[1] } : null,
        mainDish: dishKeyOfSlot ? (dishes.get(dishKeyOfSlot)?.mainDish ?? null) : null,
      };
    })
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0) || b.evaluations - a.evaluations)
    .slice(0, CRITICAL_MEALS_LIMIT);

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

  return {
    filters,
    totalEvaluations: rows.length,
    withComment,
    reports,
    reportsOpen,
    questions: questionList,
    index: {
      score: indexN > 0 ? round1(indexSum / indexN) : null,
      target,
      sampleSize: indexN,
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
      ...treatment,
      averageResolutionDays:
        resolutionCount > 0 ? round1(resolutionDaysSum / resolutionCount) : null,
      oldestOpenDays: oldestOpenDays === null ? null : Math.floor(oldestOpenDays),
    },
    participation: {
      ...participation,
      answersPerEvaluation: rows.length > 0 ? round2(answersTotal / rows.length) : null,
    },
  };
}

import { Meal } from '../types/menu';
import {
  AnswerValue,
  CommentKind,
  EvaluationFilters,
  EvaluationReport,
  EvaluationRow,
  NEGATIVE_SCALE_VALUES,
  NormalizedAnswer,
  Question,
  QuestionReport,
  SCALE_SCORES,
  SCALE_VALUES,
  ScaleValue,
  YES_NO_VALUES,
} from '../types/evaluation';
import { parseAttachments, ParsedAttachment } from '../utils/attachments';
import { addDays } from '../utils/dates';
import { isValidDate, isValidMeal } from '../utils/validation';

// Regras de negócio da avaliação por dimensões, em funções puras (sem I/O)
// para poderem ser testadas direto — evaluations.service.ts busca os dados
// no Supabase e delega para cá.

export const COMMENT_MAX = 1000;
export const DETAIL_MAX = 500;
// denúncia precisa de uma descrição mínima: só a foto não diz o que aconteceu
export const REPORT_MIN = 10;

export function isNegativeAnswer(
  question: Pick<Question, 'kind' | 'negative_answer'>,
  value: AnswerValue
) {
  return question.kind === 'escala'
    ? NEGATIVE_SCALE_VALUES.includes(value)
    : value === question.negative_answer;
}

function isValidValueFor(question: Question, value: unknown): value is AnswerValue {
  const allowed: readonly unknown[] = question.kind === 'escala' ? SCALE_VALUES : YES_NO_VALUES;
  return allowed.includes(value);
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

    if (!isValidValueFor(question, raw.value)) {
      return fail(`Resposta inválida para "${question.dimension}"`);
    }

    const negative = isNegativeAnswer(question, raw.value);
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

    answers.push({ question_id: question.id, value: raw.value, detail, reason_ids: reasonIds });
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

// Valor numérico de uma resposta para médias: escala -> 1..5;
// sim_nao -> 1 (não negativa) ou 0 (negativa), cuja média é a taxa de "ok".
function numericValue(question: Question, value: AnswerValue): number {
  if (question.kind === 'escala') return SCALE_SCORES[value as ScaleValue];
  return isNegativeAnswer(question, value) ? 0 : 1;
}

/**
 * RF09/RF11 — agrega as avaliações por pergunta (contagem por resposta,
 * média, negativas e recorrência de cada motivo) e por dia. Perguntas
 * desativadas entram só se tiverem resposta no período.
 */
export function buildReport(
  rows: EvaluationRow[],
  questions: Question[],
  filters: EvaluationFilters
): EvaluationReport {
  const questionReports = new Map<string, QuestionReport & { sum: number }>();

  for (const q of questions) {
    questionReports.set(q.id, {
      id: q.id,
      code: q.code,
      dimension: q.dimension,
      prompt: q.prompt,
      kind: q.kind,
      active: q.active,
      answered: 0,
      counts: {},
      average: null,
      negatives: 0,
      reasons: q.reasons.map((r) => ({ id: r.id, label: r.label, count: 0 })),
      sum: 0,
    });
  }

  const questionsById = new Map(questions.map((q) => [q.id, q]));
  const days = new Map<
    string,
    { evaluations: number; sums: Map<string, { sum: number; n: number }> }
  >();
  let withComment = 0;
  let reports = 0;
  // RF08 — denúncias ainda não resolvidas (sem situação gravada = recebida)
  let reportsOpen = 0;

  for (const row of rows) {
    if (row.comment) withComment += 1;
    if (row.comment_kind === 'denuncia') {
      reports += 1;
      if ((row.treatment_status ?? 'recebida') !== 'resolvida') reportsOpen += 1;
    }

    const day = days.get(row.meal_date) ?? { evaluations: 0, sums: new Map() };
    day.evaluations += 1;
    days.set(row.meal_date, day);

    for (const answer of row.evaluation_answers) {
      const question = questionsById.get(answer.question_id);
      const report = questionReports.get(answer.question_id);
      if (!question || !report) continue;

      const score = numericValue(question, answer.value);
      report.answered += 1;
      report.counts[answer.value] = (report.counts[answer.value] ?? 0) + 1;
      report.sum += score;

      if (isNegativeAnswer(question, answer.value)) {
        report.negatives += 1;
        for (const { reason_id } of answer.evaluation_answer_reasons) {
          const reason = report.reasons.find((r) => r.id === reason_id);
          if (reason) reason.count += 1;
        }
      }

      const daySum = day.sums.get(answer.question_id) ?? { sum: 0, n: 0 };
      daySum.sum += score;
      daySum.n += 1;
      day.sums.set(answer.question_id, daySum);
    }
  }

  const questionList = [...questionReports.values()]
    .filter((q) => q.active || q.answered > 0)
    .map(({ sum, ...q }) => ({
      ...q,
      average: q.answered > 0 ? round2(sum / q.answered) : null,
      reasons: q.reasons.filter((r) => r.count > 0).sort((a, b) => b.count - a.count),
    }));

  const daily = [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, { evaluations, sums }]) => ({
      date,
      evaluations,
      averages: Object.fromEntries(
        [...sums.entries()].map(([questionId, { sum, n }]) => [questionId, round2(sum / n)])
      ),
    }));

  return {
    filters,
    totalEvaluations: rows.length,
    withComment,
    reports,
    reportsOpen,
    questions: questionList,
    daily,
  };
}

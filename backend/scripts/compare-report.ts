// Confere a RPC evaluation_report_facts (sql/024) contra a referência em JS
// (factsFromRows) num banco de verdade: mesmos filtros, mesmas linhas,
// diferença de no máximo 0,0001 em cada número. Rodar depois de mudar uma
// métrica do relatório num dos dois lados:
//
//   npm run compare-report -w backend            (período padrão: 120 dias)
//   npm run compare-report -w backend -- 2026-08-01 2026-11-30
//
// Só leitura. Imprime caminhos e números agregados, nunca uma avaliação.
import { supabase } from '../src/lib/supabase';
import {
  factsFromRows,
  filterEvaluations,
  reportQuestions,
} from '../src/services/evaluation-rules';
import { listQuestions } from '../src/services/questions.service';
import type { EvaluationFilters, EvaluationRow, ReportFacts } from '../src/types/evaluation';
import { addDays, todayInRuTimeZone } from '../src/utils/dates';

const TOLERANCE = 1e-4;

async function fetchRows(f: EvaluationFilters): Promise<EvaluationRow[]> {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase
      .from('evaluations')
      .select(
        'id, meal_date, meal, comment, comment_kind, created_at, treatment_status, treatment_updated_at, report_resolved_at, evaluation_attachments(id, storage_path, content_type), evaluation_answers(question_id, option_id, detail, answer_options(id, value, label, score, negative), evaluation_answer_reasons(reason_id))'
      )
      .gte('meal_date', f.from)
      .lte('meal_date', f.to);
    if (f.meal) q = q.eq('meal', f.meal);
    if (f.commentKind) q = q.eq('comment_kind', f.commentKind);
    if (f.treatmentStatus) {
      q = q.eq('comment_kind', 'denuncia');
      q =
        f.treatmentStatus === 'recebida'
          ? q.or('treatment_status.eq.recebida,treatment_status.is.null')
          : q.eq('treatment_status', f.treatmentStatus);
    }
    const { data, error } = await q.order('id').range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  type Raw = { answer_options: unknown } & Record<string, unknown>;
  const rows = out.map((row) => ({
    ...row,
    evaluation_answers: (row.evaluation_answers as Raw[]).map(({ answer_options, ...a }) => {
      const o = (Array.isArray(answer_options) ? answer_options[0] : answer_options) as {
        score: number | string;
      } | null;
      return { ...a, option: o ? { ...o, score: Number(o.score) } : null };
    }),
  })) as unknown as EvaluationRow[];
  return filterEvaluations(rows, f);
}

// Achata os fatos em caminho → valor, com as listas indexadas pela chave
// (refeição, pergunta, opção, motivo, dia) para não depender da ordem.
function flatten(f: ReportFacts): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const put = (prefix: string, obj: object) => {
    for (const [k, v] of Object.entries(obj)) out.set(`${prefix}${k}`, v);
  };
  const { treatment, slots, questions, dayQuestions, ...top } = f;
  put('', top);
  put('treatment.', treatment);
  for (const s of slots) {
    const p = `slot[${s.date}|${s.meal}].`;
    put(p, { evaluations: s.evaluations, indexSum: s.indexSum, indexN: s.indexN });
    put(`${p}focus.`, s.focus);
    put(`${p}dish.`, s.dish);
    out.set(`${p}topReason`, s.topReason ? `${s.topReason.label} (${s.topReason.count})` : null);
  }
  for (const q of questions) {
    const p = `question[${q.questionId}].`;
    put(p, { pairs: q.pairs, correlation: q.correlation });
    for (const o of q.options) put(`${p}option[${o.id}].`, o);
    for (const r of q.reasons) out.set(`${p}reason[${r.id}]`, r.count);
  }
  for (const d of dayQuestions) put(`day[${d.date}|${d.questionId}].`, { sum: d.sum, n: d.n });
  return out;
}

function differences(expected: ReportFacts, actual: ReportFacts): string[] {
  const a = flatten(expected);
  const b = flatten(actual);
  const diffs: string[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key) ?? null;
    const y = b.get(key) ?? null;
    const same =
      typeof x === 'number' && typeof y === 'number'
        ? Math.abs(x - y) <= TOLERANCE
        : JSON.stringify(x) === JSON.stringify(y);
    if (!same) diffs.push(`${key}: js=${JSON.stringify(x)} sql=${JSON.stringify(y)}`);
  }
  return diffs.sort();
}

async function main() {
  const [fromArg, toArg] = process.argv.slice(2);
  const to = toArg ?? todayInRuTimeZone();
  const from = fromArg ?? addDays(to, -119);
  const now = new Date();
  const questions = await listQuestions(false);
  const someQuestion = questions.find((q) => q.code === 'comida') ?? questions[0];
  const someReason = questions.flatMap((q) => q.reasons)[0];

  const variants: EvaluationFilters[] = [
    { from, to },
    { from, to, meal: 'jantar' },
    { from, to, commentKind: 'denuncia' },
    { from, to, treatmentStatus: 'recebida' },
    ...(someQuestion ? [{ from, to, questionId: someQuestion.id }] : []),
    ...(someReason ? [{ from, to, reasonId: someReason.id }] : []),
  ];

  let failed = false;
  for (const filters of variants) {
    const { focus, overall, dish } = reportQuestions(questions, filters);
    const { data, error } = await supabase.rpc('evaluation_report_facts', {
      p_from: filters.from,
      p_to: filters.to,
      p_meal: filters.meal ?? null,
      p_comment_kind: filters.commentKind ?? null,
      p_treatment_status: filters.treatmentStatus ?? null,
      p_question_id: filters.questionId ?? null,
      p_reason_id: filters.reasonId ?? null,
      p_focus_id: focus?.id ?? null,
      p_dish_question_id: dish?.id ?? null,
      p_overall_id: overall?.id ?? null,
      p_now: now.toISOString(),
    });
    if (error) throw error;

    const js = factsFromRows(await fetchRows(filters), questions, filters, now);
    const diffs = differences(js, data as ReportFacts);
    const label = JSON.stringify(filters);
    if (diffs.length === 0) {
      console.log(`ok   ${label} (${js.total} avaliações)`);
    } else {
      failed = true;
      console.log(`DIFERE ${label}: ${diffs.length} valores`);
      for (const d of diffs.slice(0, 20)) console.log(`  ${d}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

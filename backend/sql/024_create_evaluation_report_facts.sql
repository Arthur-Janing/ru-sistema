-- RF09/RF10/RF11 — relatório do dashboard agregado no banco.
-- Aditiva: rodar ANTES do deploy deste código (GET /evaluations/report
-- passa a chamar esta RPC).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Antes, o backend baixava todas as avaliações do período (com respostas e
-- motivos aninhados) em páginas de 1000 e parava em 5000, sem avisar: um
-- relatório de semestre num RU cheio sairia calculado sobre parte dos
-- dados. Aqui o Postgres devolve só somas e contagens por grupo; a divisão,
-- o arredondamento e o formato final continuam no backend
-- (evaluation-rules.ts, finalizeReport), então a resposta da API não muda.
--
-- buildReport/factsFromRows (evaluation-rules.ts) é a referência executável
-- destas regras: mudou uma métrica, mudar os dois e conferir com
-- `npm run compare-report` (backend/scripts/compare-report.ts) num banco.
--
-- Regras espelhadas do JS:
--   * escala de uma pergunta = menor e maior pontuação de TODAS as opções
--     do tipo atual dela (inclusive desativadas); sem opções, 0–1
--   * score 0–100 = posição da pontuação na escala (faixa 0 → 100)
--   * índice de uma avaliação = média dos scores das respostas dela
--   * motivos só contam em resposta negativa
--   * importância = correlação de Pearson entre o score da dimensão e o da
--     experiência geral na mesma avaliação (o backend exige 10 pares)

create or replace function public.evaluation_report_facts(
  p_from date,
  p_to date,
  p_meal text default null,
  p_comment_kind text default null,
  p_treatment_status text default null,
  p_question_id uuid default null,
  p_reason_id uuid default null,
  -- pergunta foco dos recortes, a do ranking de pratos e a experiência geral
  p_focus_id uuid default null,
  p_dish_question_id uuid default null,
  p_overall_id uuid default null,
  p_now timestamptz default now(),
  p_sla_days integer default 7
) returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with ev as (
  select
    e.id, e.meal_date, e.meal, e.created_at, e.comment, e.comment_kind,
    e.treatment_status, e.treatment_updated_at, e.report_resolved_at,
    (select count(*) from public.evaluation_attachments t where t.evaluation_id = e.id)::int as attachments
  from public.evaluations e
  where e.meal_date between p_from and p_to
    and (p_meal is null or e.meal = p_meal)
    and (p_comment_kind is null or e.comment_kind = p_comment_kind)
    and (
      p_treatment_status is null
      or (e.comment_kind = 'denuncia' and coalesce(e.treatment_status, 'recebida') = p_treatment_status)
    )
    and (
      p_question_id is null
      or exists (
        select 1 from public.evaluation_answers a
        where a.evaluation_id = e.id and a.question_id = p_question_id
      )
    )
    and (
      p_reason_id is null
      or exists (
        select 1
        from public.evaluation_answers a
        join public.evaluation_answer_reasons r on r.answer_id = a.id
        where a.evaluation_id = e.id and r.reason_id = p_reason_id
      )
    )
),
scales as (
  select q.id as question_id,
    coalesce(min(o.score), 0)::float8 as smin,
    coalesce(max(o.score), 1)::float8 as smax
  from public.questions q
  left join public.answer_options o on o.answer_type_id = q.answer_type_id
  group by q.id
),
ans as (
  select
    a.id as answer_id, a.evaluation_id, a.question_id, o.id as option_id,
    o.score::float8 as score, o.negative,
    case
      when s.smax - s.smin <= 0 then 100.0
      else least(100.0, greatest(0.0, (o.score::float8 - s.smin) / (s.smax - s.smin) * 100.0))
    end as norm
  from ev
  join public.evaluation_answers a on a.evaluation_id = ev.id
  join public.answer_options o on o.id = a.option_id
  join scales s on s.question_id = a.question_id
),
evx as (
  select ev.*, i.idx
  from ev
  left join (select evaluation_id, avg(norm) as idx from ans group by evaluation_id) i
    on i.evaluation_id = ev.id
),
focus as (select evaluation_id, score, negative from ans where question_id = p_focus_id),
dishq as (select evaluation_id, score, negative from ans where question_id = p_dish_question_id),
neg_reasons as (
  select an.evaluation_id, an.question_id, r.reason_id
  from ans an
  join public.evaluation_answer_reasons r on r.answer_id = an.answer_id
  where an.negative
),
slot_top as (
  select distinct on (meal_date, meal) meal_date, meal, label, n
  from (
    select e.meal_date, e.meal, qr.label, count(*) as n
    from neg_reasons nr
    join evx e on e.id = nr.evaluation_id
    join public.question_reasons qr on qr.id = nr.reason_id
    group by e.meal_date, e.meal, qr.label
  ) s
  order by meal_date, meal, n desc, label
),
slots as (
  select
    e.meal_date, e.meal,
    count(*) as evaluations,
    coalesce(sum(e.idx), 0) as index_sum,
    count(e.idx) as index_n,
    count(f.evaluation_id) as focus_answered,
    coalesce(sum(f.score), 0) as focus_sum,
    count(*) filter (where f.negative) as focus_negatives,
    count(d.evaluation_id) as dish_answered,
    coalesce(sum(d.score), 0) as dish_sum,
    count(*) filter (where d.negative) as dish_negatives
  from evx e
  left join focus f on f.evaluation_id = e.id
  left join dishq d on d.evaluation_id = e.id
  group by e.meal_date, e.meal
),
q_options as (
  select an.question_id, o.id, o.value, o.label, o.score, o.negative,
    count(*) as count, sum(an.score) as sum
  from ans an
  join public.answer_options o on o.id = an.option_id
  group by an.question_id, o.id
),
q_reasons as (
  select nr.question_id, nr.reason_id, count(*) as count
  from neg_reasons nr
  join public.question_reasons qr on qr.id = nr.reason_id and qr.question_id = nr.question_id
  group by nr.question_id, nr.reason_id
),
pairs as (
  select an.question_id, count(*) as n, corr(an.norm, ov.norm) as r
  from ans an
  join ans ov on ov.evaluation_id = an.evaluation_id and ov.question_id = p_overall_id
  where an.question_id <> p_overall_id
  group by an.question_id
),
day_q as (
  select e.meal_date, an.question_id, sum(an.score) as sum, count(*) as n
  from ans an
  join evx e on e.id = an.evaluation_id
  group by e.meal_date, an.question_id
),
reports as (
  select
    coalesce(treatment_status, 'recebida') as status,
    attachments,
    extract(epoch from (coalesce(report_resolved_at, treatment_updated_at) - created_at)) / 86400.0
      as resolution_days,
    extract(epoch from (p_now - created_at)) / 86400.0 as age_days
  from evx
  where comment_kind = 'denuncia'
)
select jsonb_build_object(
  'total', (select count(*) from evx),
  'withComment', (select count(*) from evx where comment is not null and comment <> ''),
  'answersTotal', (
    select count(*) from public.evaluation_answers a join ev on ev.id = a.evaluation_id
  ),
  'withAttachments', (select count(*) from evx where attachments > 0),
  'attachments', (select coalesce(sum(attachments), 0) from evx),
  'sameDay', (
    select count(*) from evx
    where (created_at at time zone 'America/Sao_Paulo')::date = meal_date
  ),
  'indexSum', (select coalesce(sum(idx), 0) from evx),
  'indexN', (select count(idx) from evx),
  'treatment', (
    select jsonb_build_object(
      'reports', count(*),
      'recebida', count(*) filter (where status = 'recebida'),
      'em_apuracao', count(*) filter (where status = 'em_apuracao'),
      'resolvida', count(*) filter (where status = 'resolvida'),
      'withAttachments', count(*) filter (where attachments > 0),
      'resolutionCount', count(*) filter (where status = 'resolvida' and resolution_days >= 0),
      'resolutionDaysSum',
        coalesce(sum(resolution_days) filter (where status = 'resolvida' and resolution_days >= 0), 0),
      'resolvedWithinSla',
        count(*) filter (
          where status = 'resolvida' and resolution_days >= 0 and resolution_days <= p_sla_days
        ),
      'open', count(*) filter (where status <> 'resolvida'),
      'openOverSla', count(*) filter (where status <> 'resolvida' and age_days > p_sla_days),
      'oldestOpenDays', max(age_days) filter (where status <> 'resolvida')
    )
    from reports
  ),
  'slots', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'date', s.meal_date, 'meal', s.meal, 'evaluations', s.evaluations,
      'indexSum', s.index_sum, 'indexN', s.index_n,
      'focus', jsonb_build_object(
        'answered', s.focus_answered, 'sum', s.focus_sum, 'negatives', s.focus_negatives),
      'dish', jsonb_build_object(
        'answered', s.dish_answered, 'sum', s.dish_sum, 'negatives', s.dish_negatives),
      'topReason', case when t.label is null then null
        else jsonb_build_object('label', t.label, 'count', t.n) end
    ) order by s.meal_date, s.meal), '[]'::jsonb)
    from slots s
    left join slot_top t on t.meal_date = s.meal_date and t.meal = s.meal
  ),
  'questions', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'questionId', q.question_id,
      'options', q.options,
      'reasons', coalesce(r.reasons, '[]'::jsonb),
      'pairs', coalesce(p.n, 0),
      'correlation', p.r
    )), '[]'::jsonb)
    from (
      select question_id, jsonb_agg(jsonb_build_object(
        'id', id, 'value', value, 'label', label, 'score', score, 'negative', negative,
        'count', count, 'sum', sum
      )) as options
      from q_options group by question_id
    ) q
    left join (
      select question_id, jsonb_agg(jsonb_build_object('id', reason_id, 'count', count)) as reasons
      from q_reasons group by question_id
    ) r on r.question_id = q.question_id
    left join pairs p on p.question_id = q.question_id
  ),
  'dayQuestions', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'date', meal_date, 'questionId', question_id, 'sum', sum, 'n', n
    )), '[]'::jsonb)
    from day_q
  )
);
$$;

-- revoke explícito: o "alter default privileges ... in schema public" da 021
-- NÃO tira o execute que o Postgres dá a PUBLIC em toda função nova (o
-- padrão global; regra por schema só acrescenta). Sem isto, anon executava.
revoke execute on function public.evaluation_report_facts(
  date, date, text, text, text, uuid, uuid, uuid, uuid, uuid, timestamptz, integer
) from public, anon, authenticated;
grant execute on function public.evaluation_report_facts(
  date, date, text, text, text, uuid, uuid, uuid, uuid, uuid, timestamptz, integer
) to service_role;

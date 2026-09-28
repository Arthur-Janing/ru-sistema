-- RF05/RF08 — o canal passa a ser "avaliar/denunciar": o texto final da
-- avaliação pode ser um comentário (elogio/sugestão) ou uma denúncia, com até
-- 3 imagens anexadas (foto na hora ou da galeria).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Aditiva de propósito: submit_evaluation (5 parâmetros, usada pelo código
-- anterior) continua existindo, e a gravação nova é submit_evaluation_v2.
-- Assim a migration pode rodar antes do deploy sem derrubar o site atual.

alter table public.evaluations
  add column if not exists comment_kind text
  check (comment_kind in ('comentario', 'denuncia'));

create index if not exists evaluations_comment_kind_idx
  on public.evaluations (comment_kind)
  where comment_kind is not null;

create table if not exists public.evaluation_attachments (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.evaluations (id) on delete cascade,
  -- caminho no bucket privado evaluation-attachments (nunca uma URL pública)
  storage_path text not null unique,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 2097152),
  created_at timestamptz not null default now()
);

create index if not exists evaluation_attachments_evaluation_id_idx
  on public.evaluation_attachments (evaluation_id);

alter table public.evaluation_attachments enable row level security;

-- Bucket PRIVADO: as imagens só saem por URL assinada gerada pelo backend
-- para admin (GET /evaluations). Sem policies em storage.objects para este
-- bucket, a chave anônima não lê nem grava nada nele.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'evaluation-attachments',
  'evaluation-attachments',
  false,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

create or replace function public.submit_evaluation_v2(
  p_meal_date date,
  p_meal text,
  p_comment text,
  p_comment_kind text,
  p_dedupe_key text,
  p_answers jsonb, -- [{ "question_id", "value", "detail", "reason_ids": [] }]
  p_attachments jsonb -- [{ "storage_path", "content_type", "size_bytes" }]
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_evaluation_id uuid;
  v_answer jsonb;
  v_answer_id uuid;
begin
  insert into public.evaluations (meal_date, meal, comment, comment_kind, dedupe_key)
  values (p_meal_date, p_meal, p_comment, p_comment_kind, p_dedupe_key)
  returning id into v_evaluation_id;

  for v_answer in select * from jsonb_array_elements(p_answers) loop
    insert into public.evaluation_answers (evaluation_id, question_id, value, detail)
    values (
      v_evaluation_id,
      (v_answer ->> 'question_id')::uuid,
      v_answer ->> 'value',
      v_answer ->> 'detail'
    )
    returning id into v_answer_id;

    insert into public.evaluation_answer_reasons (answer_id, reason_id)
    select v_answer_id, reason_id::uuid
    from jsonb_array_elements_text(coalesce(v_answer -> 'reason_ids', '[]'::jsonb)) as reason_id;
  end loop;

  insert into public.evaluation_attachments (evaluation_id, storage_path, content_type, size_bytes)
  select
    v_evaluation_id,
    a ->> 'storage_path',
    a ->> 'content_type',
    (a ->> 'size_bytes')::integer
  from jsonb_array_elements(coalesce(p_attachments, '[]'::jsonb)) as a;

  return v_evaluation_id;
end;
$$;

revoke execute on function public.submit_evaluation_v2(date, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.submit_evaluation_v2(date, text, text, text, text, jsonb, jsonb) to service_role;

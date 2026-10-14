-- RF05, RF12 — tipos de resposta configuráveis pelo admin.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema), DEPOIS da 017 e
-- junto do deploy do código que usa option_id (a RPC submit_evaluation_v2
-- muda o formato de p_answers: "value" vira "option_id").
--
-- Antes, o tipo da pergunta era fixo em código: 'escala' (Ótimo…Péssimo) ou
-- 'sim_nao' (com negative_answer por pergunta). A CIAE pediu poder criar
-- outros formatos de resposta sem mexer em código, e trocar o formato de uma
-- pergunta já existente. Agora:
--   - answer_types  = um "tipo de resposta" (escala) com nome;
--   - answer_options = as opções do tipo, cada uma com rótulo, pontuação
--     (usada nas médias) e se "indica problema" (abre os motivos);
--   - questions.answer_type_id aponta para o tipo da pergunta;
--   - evaluation_answers.option_id guarda a opção escolhida (FK), no lugar
--     do texto fixo em value. Trocar o tipo de uma pergunta não quebra o
--     histórico: cada resposta antiga continua apontando para a opção (e a
--     pontuação) que valia quando foi dada.

-- ---------- Tipos de resposta ----------

create table if not exists public.answer_types (
  id uuid primary key default gen_random_uuid(),
  -- identificador estável (relatórios/CSV); o nome pode mudar
  code text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.answer_options (
  id uuid primary key default gen_random_uuid(),
  answer_type_id uuid not null references public.answer_types (id) on delete cascade,
  value text not null check (value ~ '^[a-z0-9_]{1,40}$'),
  label text not null check (char_length(label) between 1 and 40),
  -- nota da opção nas médias (escala 1–5, fração 0–1 em Sim/Não etc.)
  score numeric(6, 2) not null,
  -- resposta que "indica problema": abre os motivos e conta como negativa
  negative boolean not null default false,
  position integer not null default 0,
  -- opção desativada some do formulário, mas as respostas antigas ficam
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (answer_type_id, value)
);

create index if not exists answer_options_answer_type_id_idx
  on public.answer_options (answer_type_id);

alter table public.answer_types enable row level security;
alter table public.answer_options enable row level security;

-- ---------- Tipos iniciais ----------
-- Os dois que existiam em código (escala e sim_nao) mais formatos comuns em
-- pesquisa de satisfação de restaurante — tudo editável no painel.

insert into public.answer_types (code, name, position)
values
  ('escala', 'Ótimo a Péssimo', 10),
  ('sim_nao', 'Sim / Não ("Não" indica problema)', 20),
  ('sim_nao_inverso', 'Sim / Não ("Sim" indica problema)', 30),
  ('nota_1_5', 'Nota de 1 a 5', 40),
  ('concordancia', 'Concordância', 50),
  ('frequencia', 'Frequência', 60),
  ('quantidade', 'Quantidade da porção', 70)
on conflict (code) do nothing;

insert into public.answer_options (answer_type_id, value, label, score, negative, position)
select t.id, o.value, o.label, o.score, o.negative, o.position
from (
  values
    ('escala', 'otimo', 'Ótimo', 5, false, 10),
    ('escala', 'bom', 'Bom', 4, false, 20),
    ('escala', 'regular', 'Regular', 3, false, 30),
    ('escala', 'ruim', 'Ruim', 2, true, 40),
    ('escala', 'pessimo', 'Péssimo', 1, true, 50),
    ('sim_nao', 'sim', 'Sim', 1, false, 10),
    ('sim_nao', 'nao', 'Não', 0, true, 20),
    ('sim_nao_inverso', 'sim', 'Sim', 0, true, 10),
    ('sim_nao_inverso', 'nao', 'Não', 1, false, 20),
    ('nota_1_5', '1', '1', 1, true, 10),
    ('nota_1_5', '2', '2', 2, true, 20),
    ('nota_1_5', '3', '3', 3, false, 30),
    ('nota_1_5', '4', '4', 4, false, 40),
    ('nota_1_5', '5', '5', 5, false, 50),
    ('concordancia', 'concordo_totalmente', 'Concordo totalmente', 5, false, 10),
    ('concordancia', 'concordo', 'Concordo', 4, false, 20),
    ('concordancia', 'neutro', 'Nem concordo nem discordo', 3, false, 30),
    ('concordancia', 'discordo', 'Discordo', 2, true, 40),
    ('concordancia', 'discordo_totalmente', 'Discordo totalmente', 1, true, 50),
    ('frequencia', 'sempre', 'Sempre', 5, false, 10),
    ('frequencia', 'quase_sempre', 'Quase sempre', 4, false, 20),
    ('frequencia', 'as_vezes', 'Às vezes', 3, false, 30),
    ('frequencia', 'raramente', 'Raramente', 2, true, 40),
    ('frequencia', 'nunca', 'Nunca', 1, true, 50),
    ('quantidade', 'suficiente', 'Suficiente', 1, false, 10),
    ('quantidade', 'pouca', 'Pouca', 0, true, 20),
    ('quantidade', 'excessiva', 'Excessiva', 0, true, 30)
) as o (code, value, label, score, negative, position)
join public.answer_types t on t.code = o.code
on conflict (answer_type_id, value) do nothing;

-- ---------- Perguntas: kind/negative_answer -> answer_type_id ----------

alter table public.questions
  add column if not exists answer_type_id uuid references public.answer_types (id) on delete restrict;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'questions' and column_name = 'kind'
  ) then
    update public.questions q
    set answer_type_id = t.id
    from public.answer_types t
    where q.answer_type_id is null
      and t.code = case
        when q.kind = 'escala' then 'escala'
        when q.negative_answer = 'sim' then 'sim_nao_inverso'
        else 'sim_nao'
      end;
  end if;
end $$;

alter table public.questions alter column answer_type_id set not null;

create index if not exists questions_answer_type_id_idx on public.questions (answer_type_id);

-- as constraints que envolvem as colunas (check de kind/negative_answer)
-- caem junto com elas
alter table public.questions
  drop column if exists kind,
  drop column if exists negative_answer;

-- ---------- Respostas: value -> option_id ----------

alter table public.evaluation_answers
  add column if not exists option_id uuid references public.answer_options (id) on delete restrict;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'evaluation_answers' and column_name = 'value'
  ) then
    update public.evaluation_answers a
    set option_id = o.id
    from public.questions q
    join public.answer_options o on o.answer_type_id = q.answer_type_id
    where a.question_id = q.id
      and a.option_id is null
      and o.value = a.value;

    if exists (select 1 from public.evaluation_answers where option_id is null) then
      raise exception 'Há respostas em evaluation_answers sem opção correspondente — conferir antes de continuar';
    end if;
  end if;
end $$;

alter table public.evaluation_answers alter column option_id set not null;

create index if not exists evaluation_answers_option_id_idx
  on public.evaluation_answers (option_id);

alter table public.evaluation_answers drop column if exists value;

-- ---------- Gravação: p_answers passa a trazer option_id ----------

create or replace function public.submit_evaluation_v2(
  p_meal_date date,
  p_meal text,
  p_comment text,
  p_comment_kind text,
  p_dedupe_key text,
  p_answers jsonb, -- [{ "question_id", "option_id", "detail", "reason_ids": [] }]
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
    insert into public.evaluation_answers (evaluation_id, question_id, option_id, detail)
    values (
      v_evaluation_id,
      (v_answer ->> 'question_id')::uuid,
      (v_answer ->> 'option_id')::uuid,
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

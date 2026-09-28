-- RF05–RF11, RF13, RF14, RF16 — avaliação contínua do RU por dimensões
-- (comida, cardápio, limpeza, atendimento, tempo de espera, experiência geral).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Substitui o modelo "uma nota de 1 a 5 + comentário" de 003_create_reviews.sql:
--   - as perguntas (indicadores) e os motivos de resposta negativa ficam em
--     tabelas, editáveis pelo painel admin sem mudar código;
--   - a avaliação guarda separadamente o MOMENTO em que foi respondida
--     (created_at) e a REFEIÇÃO avaliada (meal_date + meal) — a pessoa pode
--     almoçar na terça e avaliar na quarta;
--   - nenhuma identidade é guardada (LGPD: só o necessário). Para barrar
--     avaliações repetidas guardamos só um hash HMAC do aparelho/conta
--     (dedupe_key), que não permite voltar à pessoa.
-- A tabela reviews antiga fica intocada aqui (o deploy atual ainda usa);
-- ela é removida em 008_drop_reviews.sql, depois do deploy deste código.

-- ---------- Perguntas (indicadores) ----------

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  -- identificador estável para relatórios/CSV; o texto da pergunta pode mudar
  code text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  dimension text not null check (char_length(dimension) between 1 and 60),
  prompt text not null check (char_length(prompt) between 1 and 200),
  -- escala: Ótimo | Bom | Regular | Ruim | Péssimo  ·  sim_nao: Sim | Não
  kind text not null check (kind in ('escala', 'sim_nao')),
  -- em perguntas sim_nao, qual resposta é a "negativa" (abre os motivos)
  negative_answer text check (negative_answer in ('sim', 'nao')),
  required boolean not null default false,
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'sim_nao') = (negative_answer is not null))
);

create table if not exists public.question_reasons (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 80),
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (question_id, label)
);

create index if not exists question_reasons_question_id_idx
  on public.question_reasons (question_id);

-- ---------- Configurações editáveis pelo admin ----------

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- quantos dias depois da refeição ainda dá para avaliá-la
insert into public.app_settings (key, value)
values ('janela_retroativa_dias', '3')
on conflict (key) do nothing;

-- ---------- Avaliações ----------

create table if not exists public.evaluations (
  id uuid primary key default gen_random_uuid(),
  meal_date date not null,
  meal text not null check (meal in ('cafe', 'almoco', 'jantar')),
  comment text check (char_length(comment) <= 1000),
  -- HMAC do aparelho ("d:...") ou da conta ("u:..."), nunca o id em si
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  unique (dedupe_key, meal_date, meal)
);

create index if not exists evaluations_meal_date_idx on public.evaluations (meal_date, meal);

create table if not exists public.evaluation_answers (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.evaluations (id) on delete cascade,
  -- restrict: pergunta com respostas não é apagada, só desativada (histórico)
  question_id uuid not null references public.questions (id) on delete restrict,
  value text not null check (value in ('otimo', 'bom', 'regular', 'ruim', 'pessimo', 'sim', 'nao')),
  detail text check (char_length(detail) <= 500),
  unique (evaluation_id, question_id)
);

create index if not exists evaluation_answers_question_id_idx
  on public.evaluation_answers (question_id);

create table if not exists public.evaluation_answer_reasons (
  answer_id uuid not null references public.evaluation_answers (id) on delete cascade,
  reason_id uuid not null references public.question_reasons (id) on delete restrict,
  primary key (answer_id, reason_id)
);

create index if not exists evaluation_answer_reasons_reason_id_idx
  on public.evaluation_answer_reasons (reason_id);

-- RLS ligado e sem policies: nada é acessível pela chave anônima. Leitura e
-- escrita passam só pelo backend (service role), que aplica as regras.
alter table public.questions enable row level security;
alter table public.question_reasons enable row level security;
alter table public.app_settings enable row level security;
alter table public.evaluations enable row level security;
alter table public.evaluation_answers enable row level security;
alter table public.evaluation_answer_reasons enable row level security;

-- ---------- Perguntas iniciais ----------
-- Ponto de partida da metodologia (documento da CIAE). Motivos de comida e
-- cardápio vêm do documento; os das demais dimensões são sugestões para
-- validar com a CIAE — tudo editável no painel admin.

insert into public.questions (code, dimension, prompt, kind, negative_answer, required, position)
values
  ('comida', 'Comida', 'Como estava a comida?', 'escala', null, false, 10),
  ('cardapio', 'Cardápio', 'A refeição servida estava de acordo com o cardápio divulgado?', 'sim_nao', 'nao', false, 20),
  ('limpeza_ambiente', 'Limpeza do ambiente', 'Como estava a limpeza do RU?', 'escala', null, false, 30),
  ('limpeza_mesas', 'Limpeza das mesas', 'Como estavam as mesas?', 'escala', null, false, 40),
  ('atendimento', 'Atendimento', 'Como foi o atendimento da equipe?', 'escala', null, false, 50),
  ('tempo_espera', 'Tempo de espera', 'Como você avalia o tempo de espera para ser atendido?', 'escala', null, false, 60),
  ('experiencia_geral', 'Experiência geral', 'De forma geral, como você avalia sua experiência no RU nessa refeição?', 'escala', null, true, 70)
on conflict (code) do nothing;

insert into public.question_reasons (question_id, label, position)
select q.id, r.label, r.position
from (
  values
    ('comida', 'Temperatura inadequada/comida fria', 10),
    ('comida', 'Sabor ou preparo inadequado', 20),
    ('comida', 'Aparência inadequada', 30),
    ('comida', 'Quantidade/porção inadequada', 40),
    ('comida', 'Outro', 90),
    ('cardapio', 'Faltou algum item', 10),
    ('cardapio', 'Houve substituição de item', 20),
    ('cardapio', 'O alimento servido era diferente do divulgado', 30),
    ('cardapio', 'Outro', 90),
    ('limpeza_ambiente', 'Piso sujo ou molhado', 10),
    ('limpeza_ambiente', 'Lixeiras cheias', 20),
    ('limpeza_ambiente', 'Mau cheiro', 30),
    ('limpeza_ambiente', 'Presença de insetos ou animais', 40),
    ('limpeza_ambiente', 'Outro', 90),
    ('limpeza_mesas', 'Mesas com restos de comida', 10),
    ('limpeza_mesas', 'Mesas molhadas ou engorduradas', 20),
    ('limpeza_mesas', 'Cadeiras sujas', 30),
    ('limpeza_mesas', 'Poucas mesas limpas disponíveis', 40),
    ('limpeza_mesas', 'Outro', 90),
    ('atendimento', 'Falta de cordialidade', 10),
    ('atendimento', 'Demora para ser atendido', 20),
    ('atendimento', 'Informação incorreta ou ausente', 30),
    ('atendimento', 'Demora na reposição dos alimentos', 40),
    ('atendimento', 'Outro', 90),
    ('tempo_espera', 'Fila muito longa', 10),
    ('tempo_espera', 'Fila parada ou lenta', 20),
    ('tempo_espera', 'Poucos pontos de atendimento abertos', 30),
    ('tempo_espera', 'Espera pela reposição dos alimentos', 40),
    ('tempo_espera', 'Outro', 90),
    ('experiencia_geral', 'Comida', 10),
    ('experiencia_geral', 'Limpeza', 20),
    ('experiencia_geral', 'Atendimento', 30),
    ('experiencia_geral', 'Tempo de espera', 40),
    ('experiencia_geral', 'Ambiente (barulho, lotação, conforto)', 50),
    ('experiencia_geral', 'Outro', 90)
) as r (code, label, position)
join public.questions q on q.code = r.code
on conflict (question_id, label) do nothing;

-- ---------- Gravação atômica de uma avaliação ----------
-- Avaliação + respostas + motivos numa transação só (via RPC), para nunca
-- sobrar avaliação pela metade. A validação de regra de negócio (pergunta
-- ativa, motivo obrigatório, janela retroativa) fica no backend; aqui só
-- a gravação. security invoker + execute só para service_role.

create or replace function public.submit_evaluation(
  p_meal_date date,
  p_meal text,
  p_comment text,
  p_dedupe_key text,
  p_answers jsonb -- [{ "question_id", "value", "detail", "reason_ids": [] }]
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
  insert into public.evaluations (meal_date, meal, comment, dedupe_key)
  values (p_meal_date, p_meal, p_comment, p_dedupe_key)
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

  return v_evaluation_id;
end;
$$;

revoke execute on function public.submit_evaluation(date, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_evaluation(date, text, text, text, jsonb) to service_role;

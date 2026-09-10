-- RF05/RF06/RF07/RF08/RF14 — tabela de avaliações de satisfação (almoço/jantar)
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  meal text not null check (meal in ('almoco', 'jantar')),
  rating smallint not null check (rating between 1 and 5),
  comment text,
  anonymous boolean not null default false,
  user_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists reviews_date_meal_idx on public.reviews (date, meal);

-- RLS ligado: defesa em profundidade caso a chave anônima algum dia acesse a
-- tabela direto. Por enquanto não restringimos leitura por linha (sem policy
-- de select por usuário) — o dashboard gerencial (RF09/RF10/RF11) precisa ler
-- todas as avaliações, e isso é feito pelo backend com a service role key,
-- que ignora RLS de qualquer forma.
alter table public.reviews enable row level security;

-- Nenhuma policy de insert é criada de propósito: a chave anônima não pode
-- escrever direto na tabela. Toda escrita (avaliação anônima ou identificada)
-- passa pelo backend em POST /reviews, que usa a service role key.

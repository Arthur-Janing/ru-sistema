-- RF09/RF10/RF11 — refeições servidas e resto-ingesta por refeição.
-- Aditiva: rodar ANTES do deploy deste código.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Números que a gestão de restaurante usa e o sistema não tinha:
--   * refeições servidas — dão a taxa de participação real da avaliação
--     (avaliações ÷ refeições servidas), em vez do número solto;
--   * peso distribuído e peso do resto (o que volta no prato) — o índice de
--     resto-ingesta (resto ÷ distribuído) e o resto por pessoa, cruzados com
--     a nota de cada prato no dashboard;
--   * sobra limpa — o que foi produzido e não chegou a ser servido.
-- Tudo opcional: dá para começar só com as refeições servidas. Registrado
-- na aba Cardápio → Produção (quem tem a aba Cardápio).

create table if not exists public.meal_production (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  meal text not null check (meal in ('cafe', 'almoco', 'jantar')),
  served_count integer check (served_count between 0 and 20000),
  distributed_kg numeric(8, 2) check (distributed_kg > 0 and distributed_kg <= 10000),
  leftover_kg numeric(8, 2) check (leftover_kg >= 0 and leftover_kg <= 10000),
  surplus_kg numeric(8, 2) check (surplus_kg >= 0 and surplus_kg <= 10000),
  updated_by_id uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (date, meal),
  -- o resto sai do que foi distribuído
  check (leftover_kg is null or distributed_kg is null or leftover_kg <= distributed_kg)
);

-- FK coberta por índice (advisor do Supabase, como na 004)
create index if not exists meal_production_updated_by_id_idx
  on public.meal_production (updated_by_id)
  where updated_by_id is not null;

-- RLS ligado por padrão (defesa em profundidade); só o backend (service
-- role) acessa, e a 021 já tira privilégios de anon/authenticated.
alter table public.meal_production enable row level security;

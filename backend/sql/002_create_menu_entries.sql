-- RF01/RF02/RF03/RF04 — tabela de entradas de cardápio (almoço/jantar por data)
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)

create table if not exists public.menu_entries (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  meal text not null check (meal in ('almoco', 'jantar')),
  main_dish text not null,
  sides text,
  dessert text,
  nutrition_info jsonb,
  created_by_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (date, meal)
);

create index if not exists menu_entries_date_idx on public.menu_entries (date);

-- RLS ligado por padrão: o backend acessa via service role (que ignora RLS),
-- então isto é defesa em profundidade caso a chave anônima algum dia leia/escreva
-- direto nesta tabela.
alter table public.menu_entries enable row level security;

-- RF03/RF04: consulta de cardápio é pública, então liberamos leitura geral
-- (inclusive para a chave anônima, sem exigir login).
create policy "menu_entries: leitura pública"
  on public.menu_entries for select
  using (true);

-- Nenhuma policy de insert/update/delete é criada de propósito: escrita só
-- acontece pelo backend com a service role key (RF01/RF02 exigem admin,
-- validado no middleware requireAuth + requireAdmin, nunca só no frontend).

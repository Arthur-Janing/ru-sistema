-- RF15 — envio de notificações pelo admin. Um aviso escrito no painel
-- ("RU fechado no feriado", "cardápio da semana publicado") aparece na
-- central de avisos do app para todo mundo e, para quem ativou no aparelho,
-- chega também como notificação push (Web Push com chaves VAPID).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Aditiva: só cria tabelas novas. Pode rodar antes do deploy do código.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 500),
  priority text not null default 'normal' check (priority in ('normal', 'importante')),
  -- aba do app aberta ao tocar no aviso (null = só abre o app)
  action text check (action in ('cardapio', 'avaliar')),
  -- depois disso o aviso some da central do app (null = até ser removido)
  expires_at timestamptz,
  created_by_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- resultado do disparo push (aparelhos que receberam / que falharam)
  push_sent integer not null default 0,
  push_failed integer not null default 0
);

create index if not exists notifications_created_at_idx
  on public.notifications (created_at desc);

create index if not exists notifications_created_by_id_idx
  on public.notifications (created_by_id);

alter table public.notifications enable row level security;

-- Aparelhos inscritos para receber push. Sem nenhuma identidade (RF14): só o
-- endereço do serviço de push do navegador e as chaves públicas de
-- criptografia que ele gerou. O endpoint é único por aparelho/navegador.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique check (char_length(endpoint) <= 1000),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

-- Nenhuma policy nas duas tabelas: só o backend (service role) lê e grava.
-- Os avisos públicos saem por GET /notifications, nunca direto do banco.

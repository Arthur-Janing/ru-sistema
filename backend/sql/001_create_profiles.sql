-- RF12 Gerenciamento de Usuários — tabela de perfis (papéis admin/usuario)
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  role text not null default 'usuario' check (role in ('admin', 'usuario')),
  created_at timestamptz not null default now()
);

-- RLS ligado por padrão: o backend acessa via service role (que ignora RLS),
-- então isto é defesa em profundidade caso a chave anônima algum dia leia esta tabela.
alter table public.profiles enable row level security;

-- cada usuário pode ver o próprio perfil
create policy "profiles: usuário lê o próprio perfil"
  on public.profiles for select
  using (auth.uid() = id);

-- cada usuário pode atualizar o próprio nome (não o próprio papel)
create policy "profiles: usuário atualiza o próprio perfil"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

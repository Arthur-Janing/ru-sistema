-- Otimização das policies de public.profiles (sql/001_create_profiles.sql).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Origem: apontado pelo advisor de performance do Supabase
-- (auth_rls_initplan) — auth.uid() dentro de uma policy é reavaliado a cada
-- linha; envolvido em (select auth.uid()) o Postgres avalia uma vez só por
-- consulta (initplan), mesmo resultado, plano de execução melhor em escala.
-- Comportamento das policies não muda (mesma condição, só o wrapper).

drop policy if exists "profiles: usuário lê o próprio perfil" on public.profiles;
create policy "profiles: usuário lê o próprio perfil"
  on public.profiles for select
  using ((select auth.uid()) = id);

drop policy if exists "profiles: usuário atualiza o próprio perfil" on public.profiles;
create policy "profiles: usuário atualiza o próprio perfil"
  on public.profiles for update
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

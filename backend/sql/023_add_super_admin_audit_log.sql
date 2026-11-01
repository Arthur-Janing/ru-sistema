-- RF12 / RNF Segurança — super admin e log de tudo o que é feito no painel.
-- Aditiva: rodar ANTES do deploy deste código (o backend passa a ler
-- profiles.is_super_admin em toda rota protegida).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Super admin é um admin com uma marcação a mais: vê a aba Logs, com toda
-- ação feita no painel (cardápio, perguntas, tipos de resposta, avisos,
-- denúncias, usuários, exportações). A marcação só muda por SQL — não há
-- rota para isso, então nenhum admin consegue se promover nem tirar a
-- marcação de outro pela tela Usuários. Para marcar alguém:
--
--   update public.profiles set is_super_admin = true
--   where id = (select id from auth.users where email = '<e-mail>');
--
-- admin_audit_log (sql/021) passa a receber todas as ações do painel
-- (middleware/audit.ts), não só convites e papéis.

-- ---------- super admin ----------

alter table public.profiles
  add column if not exists is_super_admin boolean not null default false;

-- Super admin é sempre admin: rebaixar a conta pela tela Usuários (PATCH
-- /auth/users/:id/role) esbarra aqui, e o backend responde 409. Para tirar o
-- papel, primeiro desmarca por SQL.
alter table public.profiles drop constraint if exists profiles_super_admin_is_admin_check;
alter table public.profiles
  add constraint profiles_super_admin_is_admin_check check (not is_super_admin or role = 'admin');

-- ---------- log ----------

-- Nome de quem fez no momento da ação: actor_id vira null se a conta for
-- apagada, e o log não pode perder o "quem".
alter table public.admin_audit_log
  add column if not exists actor_name text;

-- filtro por tipo de ação na aba Logs
create index if not exists admin_audit_log_action_created_at_idx
  on public.admin_audit_log (action, created_at desc);

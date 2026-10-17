-- RNF Segurança — a chave anônima não acessa nada no banco.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- O frontend nunca fala com o Supabase: toda leitura e escrita passa pelo
-- backend, com a service role (ver docs/arquitetura.md). Mesmo assim o
-- Supabase dá a anon e authenticated todos os privilégios (SELECT, INSERT,
-- UPDATE, DELETE, TRUNCATE...) em toda tabela, sequência e função do schema
-- public, inclusive nas criadas depois. A proteção dependia só do RLS, e uma
-- policy errada bastava para abrir uma tabela pela API pública do Supabase —
-- foi o caso de profiles, corrigido na 020. Esta migration tira todos os
-- privilégios desses dois papéis, também dos objetos criados daqui para
-- frente. O RLS e as policies continuam ligados (defesa em profundidade),
-- mas sem privilégio nenhuma policy chega a liberar nada.
--
-- Também cria admin_audit_log: quem convidou, cancelou convite ou mudou o
-- papel de quem (backend/src/services/audit.service.ts).
--
-- Idempotente e pode rodar antes do deploy: o backend usa a service role,
-- que não é afetada. admin_audit_log precisa existir antes do código que
-- grava nela — sem ela o backend só registra o erro no log.

-- Objetos criados daqui para frente (as migrations rodam como postgres):
-- nada para anon/authenticated, e função nova não nasce executável por
-- qualquer um (public) — cada RPC concede execute só à service_role.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  -- convite_enviado | convite_cancelado | papel_alterado
  action text not null,
  -- sem FK: o alvo pode já ter sido apagado (convite cancelado)
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_created_at_idx
  on public.admin_audit_log (created_at desc);

create index if not exists admin_audit_log_actor_id_idx
  on public.admin_audit_log (actor_id)
  where actor_id is not null;

alter table public.admin_audit_log enable row level security;

-- O que já existe. Revogar na tabela também revoga os privilégios por coluna
-- (o UPDATE (name) de profiles que a 020 tinha mantido — o app não usa).
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;
-- o gatilho set_report_treatment_default ainda estava executável por public;
-- as RPCs já concedem execute só à service_role (007, 009, 012, 013, 017, 019)
revoke execute on all functions in schema public from public;

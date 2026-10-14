-- RF14 — limite diário de avaliações por APARELHO (ou conta), com teto por
-- rede. O limite da 012 era só por IP, e todo mundo no mesmo Wi-Fi (o do
-- campus, por exemplo) sai pra internet com um único IP público: três
-- pessoas avaliavam e a quarta era barrada "para esta rede". Decisão do
-- projeto (10/2026): 3 por dia por aparelho/conta (chave = o mesmo HMAC do
-- dedupe_key, sql/007) + um teto maior por IP por dia (padrão 30) só pra
-- cortar spam saindo de um ponto só — ver docs/decisoes-tecnicas.md.
--
-- A tabela e as funções passam a receber uma chave genérica já hasheada
-- ("d:…" aparelho, "u:…" conta, "ip:…" rede — src/utils/dedupe.ts); nada é
-- gravado em texto puro, como antes.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Pode rodar ANTES do deploy: as funções antigas (check_and_increment_ip_limit,
-- release_ip_limit) continuam existindo como atalhos pras novas, então o
-- backend já implantado segue funcionando. Removê-las fica pra uma migration
-- futura, depois do deploy deste código.

-- Idempotente: só renomeia se a tabela antiga ainda existir.
do $$
begin
  if to_regclass('public.evaluation_ip_limits') is not null then
    alter table public.evaluation_ip_limits rename to evaluation_daily_limits;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'evaluation_daily_limits' and column_name = 'ip_hash'
  ) then
    alter table public.evaluation_daily_limits rename column ip_hash to limit_key;
  end if;
end;
$$;

create table if not exists public.evaluation_daily_limits (
  limit_key text not null,
  day date not null,
  count integer not null default 0,
  primary key (limit_key, day)
);

alter table public.evaluation_daily_limits enable row level security;
-- Sem policies: só o backend (service role) lê/escreve nesta tabela.

-- Incrementa o contador de (limit_key, day) e devolve se ainda está dentro do
-- limite — na mesma operação, pra duas requisições concorrentes da mesma
-- chave não passarem as duas (mesma lógica da 012).
create or replace function public.check_and_increment_daily_limit(
  p_key text,
  p_day date,
  p_limit integer
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.evaluation_daily_limits (limit_key, day, count)
  values (p_key, p_day, 1)
  on conflict (limit_key, day) do update
    set count = public.evaluation_daily_limits.count + 1
  returning count into v_count;

  return v_count <= p_limit;
end;
$$;

-- Devolve a vaga quando a avaliação NÃO foi gravada (409 duplicada, upload ou
-- banco que falhou) — mesma lógica da 013.
create or replace function public.release_daily_limit(
  p_key text,
  p_day date
) returns void
language sql
security invoker
set search_path = ''
as $$
  update public.evaluation_daily_limits
    set count = greatest(count - 1, 0)
  where limit_key = p_key and day = p_day;
$$;

revoke execute on function public.check_and_increment_daily_limit(text, date, integer) from public, anon, authenticated;
grant execute on function public.check_and_increment_daily_limit(text, date, integer) to service_role;
revoke execute on function public.release_daily_limit(text, date) from public, anon, authenticated;
grant execute on function public.release_daily_limit(text, date) to service_role;

-- Compatibilidade com o backend anterior (só limite por IP): atalhos pras
-- funções novas, com as mesmas assinaturas. Remover numa migration futura.
create or replace function public.check_and_increment_ip_limit(
  p_ip_hash text,
  p_day date,
  p_limit integer
) returns boolean
language sql
security invoker
set search_path = ''
as $$
  select public.check_and_increment_daily_limit(p_ip_hash, p_day, p_limit);
$$;

create or replace function public.release_ip_limit(
  p_ip_hash text,
  p_day date
) returns void
language sql
security invoker
set search_path = ''
as $$
  select public.release_daily_limit(p_ip_hash, p_day);
$$;

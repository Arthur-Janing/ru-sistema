-- RF14/LGPD — a avaliação continua totalmente anônima (nenhuma identidade é
-- gravada), mas limitada a 3 envios por IP por dia — decisão do projeto
-- (10/2026), complementar à deduplicação por aparelho/conta
-- (dedupe_key, sql/007). O IP nunca é gravado em texto puro: só um HMAC
-- (ver src/utils/dedupe.ts, ipHashKey), no mesmo espírito do dedupe_key.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Aditiva: só cria tabela e função novas. Pode rodar antes do deploy.

create table if not exists public.evaluation_ip_limits (
  ip_hash text not null,
  day date not null,
  count integer not null default 0,
  primary key (ip_hash, day)
);

alter table public.evaluation_ip_limits enable row level security;
-- Sem policies: só o backend (service role) lê/escreve nesta tabela.

-- Incrementa o contador do (ip_hash, day) e devolve se ainda está dentro do
-- limite — incrementa e checa na mesma operação (evita janela de corrida
-- entre "ler o contador" e "decidir se deixa passar" sob requisições
-- concorrentes do mesmo IP).
create or replace function public.check_and_increment_ip_limit(
  p_ip_hash text,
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
  insert into public.evaluation_ip_limits (ip_hash, day, count)
  values (p_ip_hash, p_day, 1)
  on conflict (ip_hash, day) do update
    set count = public.evaluation_ip_limits.count + 1
  returning count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke execute on function public.check_and_increment_ip_limit(text, date, integer) from public, anon, authenticated;
grant execute on function public.check_and_increment_ip_limit(text, date, integer) to service_role;

-- RF14 — devolve a vaga do limite diário por IP quando a avaliação NÃO foi
-- gravada (refeição já avaliada -> 409, upload de imagem que falhou, erro do
-- banco). Complementa check_and_increment_ip_limit (sql/012): aquela
-- incrementa antes de gravar (para não ter janela de corrida); esta desfaz o
-- incremento quando a gravação não acontece. Sem ela, uma pessoa que
-- reenviasse a mesma refeição duas vezes (refresh depois de erro de rede)
-- gastava a cota de 3 do dia e não conseguia mais avaliar a terceira refeição.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Aditiva: só cria uma função nova. Pode rodar antes do deploy. Enquanto não
-- rodar, o backend só loga o erro da RPC e segue — o comportamento volta a ser
-- o anterior (vaga consumida), nada quebra.

create or replace function public.release_ip_limit(
  p_ip_hash text,
  p_day date
) returns void
language sql
security invoker
set search_path = ''
as $$
  update public.evaluation_ip_limits
    set count = greatest(count - 1, 0)
  where ip_hash = p_ip_hash and day = p_day;
$$;

revoke execute on function public.release_ip_limit(text, date) from public, anon, authenticated;
grant execute on function public.release_ip_limit(text, date) to service_role;

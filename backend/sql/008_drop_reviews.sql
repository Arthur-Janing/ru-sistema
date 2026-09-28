-- Remove a tabela reviews (modelo antigo de nota única 1–5), substituída
-- por evaluations em 007_create_evaluations.sql.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema) SÓ DEPOIS do deploy
-- do código que usa evaluations — antes disso, o site em produção ainda
-- grava em reviews.
--
-- Trava de segurança: aborta se ainda houver avaliações no modelo antigo,
-- para ninguém perder dados por engano (migrar antes, se for o caso).

do $$
begin
  if exists (select 1 from public.reviews) then
    raise exception 'reviews ainda tem linhas — migre os dados antes de remover a tabela';
  end if;
end $$;

drop table if exists public.reviews;

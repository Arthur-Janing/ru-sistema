-- RF01/RF02 — quantas vezes cada prato do catálogo (sql/029) já saiu no
-- cardápio, para a lista de escolha mostrar primeiro os mais usados.
-- Aditiva: rodar ANTES do deploy deste código.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Conta direto em menu_entries (cada refeição em que o prato aparece = 1;
-- jantar igual ao almoço conta as duas), em vez de um contador gravado a
-- cada salvamento: editar ou remover uma refeição não deixa o número
-- errado. Itens fixos: a lista da própria refeição ou, sem ela, a lista
-- padrão de Configurações (é o que o cardápio público mostra). A ligação
-- com o catálogo é pela mesma chave do nome (dish_name_key).

create or replace function public.dish_usage()
returns table (dish_category text, dish_key text, uses integer)
language sql
stable
set search_path = ''
as $$
  with defaults as (
    select coalesce(
      (select s.value from public.app_settings s
       where s.key = 'cardapio_itens_fixos' and jsonb_typeof(s.value) = 'array'),
      '[]'::jsonb
    ) as items
  ),
  appearances as (
    select 'carne'::text as cat, public.dish_name_key(m.main_dish) as k
    from public.menu_entries m
    union all
    select 'guarnicao', public.dish_name_key(m.garnish)
    from public.menu_entries m where m.garnish is not null
    union all
    select 'salada', public.dish_name_key(m.salads)
    from public.menu_entries m where m.salads is not null
    union all
    select 'sobremesa', public.dish_name_key(m.dessert)
    from public.menu_entries m where m.dessert is not null
    union all
    select 'fixo', public.dish_name_key(f.item)
    from public.menu_entries m
    cross join defaults d
    cross join lateral jsonb_array_elements_text(coalesce(m.fixed_items, d.items)) as f(item)
  )
  select a.cat, a.k, count(*)::integer
  from appearances a
  where a.k <> ''
  group by a.cat, a.k
$$;

-- função nova nasce executável por PUBLIC (ver sql/README.md, convenção da 024)
revoke execute on function public.dish_usage() from public, anon, authenticated;
grant execute on function public.dish_usage() to service_role;

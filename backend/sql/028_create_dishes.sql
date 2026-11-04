-- RF01/RF02 — catálogo de pratos do cardápio. Quem preenche o cardápio
-- escolhe numa lista em vez de digitar toda semana o mesmo "Frango assado
-- c/ ervas": um prato por linha, separado nas mesmas seções do quadro do RU
-- (fixo, carne, guarnição, salada, sobremesa), com o sim/não de lácteos,
-- glúten e origem animal que o quadro declara — escolher o prato já marca
-- essas caixas no formulário.
-- Aditiva: rodar ANTES do deploy deste código.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- menu_entries continua guardando o TEXTO do prato (não um id): o cardápio
-- publicado, o histórico e os relatórios não mudam se alguém renomear ou
-- desativar um prato do catálogo depois. Ao salvar um cardápio com um prato
-- que não está no catálogo, o backend o cadastra (services/dishes.service.ts).

-- Chave de comparação do nome: minúsculas, sem acento, só letras e números
-- separados por um espaço — "Almôndegas ao molho" e "ALMONDEGAS  AO MOLHO"
-- são o mesmo prato. Mesma regra de normalizeText (backend/src/utils/themes.ts)
-- para os caracteres do português. translate() em vez de unaccent: a coluna
-- gerada exige função imutável.
create or replace function public.dish_name_key(name text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select btrim(regexp_replace(
    lower(translate(
      name,
      'áàâãäåéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
      'aaaaaaeeeeiiiiooooouuuucnaaaaaaeeeeiiiiooooouuuucn'
    )),
    '[^a-z0-9]+', ' ', 'g'
  ))
$$;

-- função nova nasce executável por PUBLIC (ver sql/README.md, convenção da 024)
revoke execute on function public.dish_name_key(text) from public, anon, authenticated;
grant execute on function public.dish_name_key(text) to service_role;

create table if not exists public.dishes (
  id uuid primary key default gen_random_uuid(),
  -- seção do quadro: fixo (arroz, feijão...), carne (prato principal),
  -- guarnição, salada, sobremesa
  category text not null
    check (category in ('fixo', 'carne', 'guarnicao', 'salada', 'sobremesa')),
  name text not null check (char_length(name) between 2 and 200),
  name_key text generated always as (public.dish_name_key(name)) stored,
  -- "contém lácteos / contém glúten" (carne e guarnição) e "adição
  -- intencional de origem animal" (guarnição), como o quadro do RU
  lactose boolean not null default false,
  gluten boolean not null default false,
  animal_origin boolean not null default false,
  -- desativado some da lista de escolha, mas o cardápio antigo continua igual
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category, name_key)
);

alter table public.dishes enable row level security;

-- Pratos dos quadros de 28/09 a 08/11/2026 (fotos enviadas pela CIAE), com o
-- sim/não de cada um. Quando o mesmo prato apareceu com marcações diferentes
-- em semanas diferentes, ficou o "sim" (declarar a mais é o lado seguro para
-- quem tem restrição) — a nutricionista confere na aba Cardápio → Pratos.
insert into public.dishes (category, name, lactose, gluten, animal_origin) values
  ('fixo', 'Arroz branco', false, false, false),
  ('fixo', 'Arroz integral', false, false, false),
  ('fixo', 'Feijão', false, false, false),
  ('fixo', 'Proteína vegetal', false, false, false),

  ('carne', 'Frango assado c/ ervas', false, false, false),
  ('carne', 'Frango assado c/ ervas e mostarda', false, false, false),
  ('carne', 'Frango grelhado acebolado', true, false, false),
  ('carne', 'Filé de peito grelhado e acebolado', false, false, false),
  ('carne', 'Filé de frango grelhado ao molho branco', true, false, false),
  ('carne', 'Frango grelhado ao molho branco c/ ervilhas', true, false, false),
  ('carne', 'Frango à parmegiana', false, true, false),
  ('carne', 'Frango xadrez', false, false, false),
  ('carne', 'Iscas de frango crocante empanado', false, true, false),
  ('carne', 'Strogonoff de frango cremoso', true, false, false),
  ('carne', 'Fricassê cremoso c/ batata palha', true, false, false),
  ('carne', 'Lasanha de frango', true, true, false),
  ('carne', 'Lasanha à bolonhesa', true, true, false),
  ('carne', 'Almôndegas ao molho de tomate', false, true, false),
  ('carne', 'Almôndegas ao molho pomodoro', false, true, false),
  ('carne', 'Carne de panela ao molho madeira', false, false, false),
  ('carne', 'Carne de panela c/ cenoura e batata', false, false, false),
  ('carne', 'Carne moída c/ legumes', false, false, false),
  ('carne', 'Carne moída à primavera', false, false, false),
  ('carne', 'Lombo suíno assado ao molho oriental', false, false, false),
  ('carne', 'Mignon suíno c/ abacaxi', false, false, false),
  ('carne', 'Bisteca suína grelhada', false, false, false),
  ('carne', 'Toscana acebolada', false, false, false),
  ('carne', 'Toscana assada', false, false, false),
  ('carne', 'Peixe à milanesa', false, false, false),

  ('guarnicao', 'Macarrão ao molho pesto', false, true, true),
  ('guarnicao', 'Macarrão ao molho pomodoro', false, true, true),
  ('guarnicao', 'Macarrão ao molho branco', true, true, true),
  ('guarnicao', 'Macarrão ao molho rosé', false, true, true),
  ('guarnicao', 'Macarrão ao alho e óleo', false, true, true),
  ('guarnicao', 'Macarrão c/ ervas finas', false, true, true),
  ('guarnicao', 'Purê de batata', true, false, true),
  ('guarnicao', 'Purê de batata doce', true, false, true),
  ('guarnicao', 'Purê de moranga', true, false, true),
  ('guarnicao', 'Quibebe de moranga', false, false, false),
  ('guarnicao', 'Polenta tradicional', false, false, false),
  ('guarnicao', 'Farofa tradicional', false, false, false),
  ('guarnicao', 'Farofa à moda da casa', false, false, true),
  ('guarnicao', 'Farofa c/ banana', false, false, true),
  ('guarnicao', 'Farofa c/ cenoura', false, false, false),
  ('guarnicao', 'Batata doce c/ especiarias', false, false, true),
  ('guarnicao', 'Legumes gratinados', false, false, false),
  ('guarnicao', 'Seleta de legumes', false, false, false),
  ('guarnicao', 'Repolho refogado na manteiga', false, false, true),
  ('guarnicao', 'Pirão de peixe', false, false, true),

  ('salada', '2 opções', false, false, false),
  ('sobremesa', '1 opção', false, false, false)
on conflict (category, name_key) do nothing;

-- E tudo o que já foi cadastrado no cardápio antes do catálogo existir: o
-- nome e as marcações da vez mais recente em que o prato apareceu. Os nomes
-- da lista acima têm prioridade (on conflict do nothing).
insert into public.dishes (category, name, lactose, gluten, animal_origin)
select distinct on (category, public.dish_name_key(name))
  category, name, lactose, gluten, animal_origin
from (
  select 'carne' as category, btrim(main_dish) as name,
    coalesce((item_flags -> 'main_dish' ->> 'lactose')::boolean, false) as lactose,
    coalesce((item_flags -> 'main_dish' ->> 'gluten')::boolean, false) as gluten,
    false as animal_origin, updated_at
  from public.menu_entries
  union all
  select 'guarnicao', btrim(garnish),
    coalesce((item_flags -> 'garnish' ->> 'lactose')::boolean, false),
    coalesce((item_flags -> 'garnish' ->> 'gluten')::boolean, false),
    coalesce((item_flags -> 'garnish' ->> 'animal_origin')::boolean, false), updated_at
  from public.menu_entries where garnish is not null
  union all
  select 'salada', btrim(salads), false, false, false, updated_at
  from public.menu_entries where salads is not null
  union all
  select 'sobremesa', btrim(dessert), false, false, false, updated_at
  from public.menu_entries where dessert is not null
  union all
  select 'fixo', btrim(f.item), false, false, false, m.updated_at
  from public.menu_entries m, jsonb_array_elements_text(m.fixed_items) as f(item)
  where jsonb_typeof(m.fixed_items) = 'array'
  union all
  -- a lista padrão de itens fixos (Configurações, sql/015)
  select 'fixo', btrim(f.item), false, false, false, s.updated_at
  from public.app_settings s, jsonb_array_elements_text(s.value) as f(item)
  where s.key = 'cardapio_itens_fixos' and jsonb_typeof(s.value) = 'array'
) as history
where char_length(name) between 2 and 200 and public.dish_name_key(name) <> ''
order by category, public.dish_name_key(name), updated_at desc
on conflict (category, name_key) do nothing;

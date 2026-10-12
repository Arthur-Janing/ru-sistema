-- RF01/RF02/RF03 — cardápio no formato que o RU divulga hoje (quadro do
-- restaurante terceirizado): itens fixos do dia, prato principal ("carne"),
-- guarnição, saladas e sobremesa, com "contém lácteos / contém glúten" por
-- item e "adição intencional de origem animal" na guarnição, mais a
-- nutricionista responsável (CRN) e o aviso "cardápio sujeito a alteração".
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Aditiva: colunas novas (nulas) e três configurações com valor inicial.
-- `sides` continua existindo ("outros acompanhamentos").

alter table public.menu_entries
  add column if not exists garnish text check (char_length(garnish) <= 200),
  add column if not exists salads text check (char_length(salads) <= 200),
  -- { "main_dish": { "lactose": bool, "gluten": bool },
  --   "garnish":   { "lactose": bool, "gluten": bool, "animal_origin": bool } }
  add column if not exists item_flags jsonb;

insert into public.app_settings (key, value)
values
  ('cardapio_itens_fixos', '["Arroz branco", "Arroz integral", "Feijão", "Proteína vegetal"]'),
  ('cardapio_nutricionista', '""'),
  ('cardapio_aviso', '"Cardápio sujeito a alteração."')
on conflict (key) do nothing;

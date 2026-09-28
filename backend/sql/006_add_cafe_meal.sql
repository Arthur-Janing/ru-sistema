-- RF01–RF08 — adiciona o café da manhã ('cafe') como terceira refeição,
-- além de almoço e jantar, em menu_entries e reviews.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- As constraints de check criadas inline nas migrations 002/003 receberam o
-- nome padrão do Postgres (<tabela>_meal_check). Recriamos com a nova lista;
-- "if exists" mantém o script reaplicável.

alter table public.menu_entries drop constraint if exists menu_entries_meal_check;
alter table public.menu_entries
  add constraint menu_entries_meal_check check (meal in ('cafe', 'almoco', 'jantar'));

alter table public.reviews drop constraint if exists reviews_meal_check;
alter table public.reviews
  add constraint reviews_meal_check check (meal in ('cafe', 'almoco', 'jantar'));

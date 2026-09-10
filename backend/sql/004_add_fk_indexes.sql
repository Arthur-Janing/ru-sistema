-- Índices de cobertura para as foreign keys criadas nas migrations 002/003.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Origem: apontado pelo advisor de performance do Supabase
-- (unindexed_foreign_keys) — sem índice, consultas/joins/deletes que
-- filtram por essas colunas (ex.: apagar um profile e checar o que
-- referencia ele) fazem sequential scan nas tabelas menu_entries/reviews.

create index if not exists menu_entries_created_by_id_idx
  on public.menu_entries (created_by_id);

create index if not exists reviews_user_id_idx
  on public.reviews (user_id);

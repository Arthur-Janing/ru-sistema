-- RF01/RF02/RF03 — itens fixos ajustáveis por refeição. A lista padrão
-- (arroz branco, arroz integral, feijão, proteína vegetal) continua em
-- app_settings ('cardapio_itens_fixos'); esta coluna guarda, só quando o
-- admin precisar, a lista daquela refeição em particular (ex.: "feijão preto"
-- numa quarta, sem arroz integral num feriado, lista vazia no café da manhã).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Aditiva: coluna nova, nula. null = usa a lista padrão de app_settings;
-- lista (mesmo vazia) = substitui a padrão só nessa refeição.

alter table public.menu_entries
  -- ["Arroz branco", "Feijão preto", ...] — validado no backend (até 20 itens
  -- de até 60 caracteres, os mesmos limites da lista padrão)
  add column if not exists fixed_items jsonb
    check (fixed_items is null or jsonb_typeof(fixed_items) = 'array');

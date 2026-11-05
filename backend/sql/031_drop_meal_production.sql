-- Remove a funcionalidade "Produção e resto" (refeições servidas, peso
-- distribuído, resto e sobra por refeição — sql/026), retirada do sistema a
-- pedido da dupla em 11/2026: sai a tela Cardápio → "Produção e resto", os
-- indicadores de participação real e resto-ingesta do Dashboard e do
-- relatório mensal e a rota /production.
-- DESTRUTIVA: apaga a tabela e os registros. Rodar DEPOIS do deploy do
-- código que não usa mais a tabela (com o código antigo no ar, o dashboard
-- só perdia o bloco de produção, mas PUT /production daria erro).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Nada depende da tabela (nenhuma view ou função a cita; conferido no
-- catálogo antes de rodar). As políticas de RLS e o índice vão junto.

drop table if exists public.meal_production;

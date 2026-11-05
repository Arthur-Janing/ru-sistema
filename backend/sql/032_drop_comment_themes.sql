-- Remove a funcionalidade "Temas dos comentários" (palavras-chave por tema e
-- contagem dos comentários do período — sql/027), retirada do sistema a
-- pedido da dupla em 11/2026: sai o painel do Dashboard, a seção do
-- relatório mensal, o editor em Perguntas → Temas dos comentários e a rota
-- /comment-themes.
-- DESTRUTIVA: apaga a tabela e os temas cadastrados. Rodar DEPOIS do deploy
-- do código que não usa mais a tabela (com o código antigo no ar, o
-- Dashboard e a aba Perguntas dariam erro ao buscar os temas).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Nada depende da tabela (nenhuma view ou função a cita; conferido no
-- catálogo em 05/11/2026) e o log do painel não tem nenhum registro
-- tema_criado/tema_alterado. As políticas de RLS e os checks vão junto.

drop table if exists public.comment_themes;

-- Remove submit_evaluation (versão de 5 parâmetros, de 007), substituída por
-- submit_evaluation_v2 (009: denúncia + imagens).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema) SÓ DEPOIS do deploy
-- do código que chama submit_evaluation_v2 — antes disso, o site em produção
-- ainda usa a versão antiga.

drop function if exists public.submit_evaluation(date, text, text, text, jsonb);

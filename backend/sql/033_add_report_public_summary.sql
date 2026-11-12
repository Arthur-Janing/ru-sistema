-- RF08/RF16 — o mural "você falou, nós fizemos" passa a dizer QUAL foi a
-- denúncia respondida.
-- Aditiva: rodar ANTES do deploy deste código.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Até aqui o mural mostrava só a categoria e a resposta, e quem lia não
-- sabia do que a resposta estava falando. O texto original da denúncia
-- continua sem sair (pode ter nome, horário, descrição de alguém): o que
-- aparece é um resumo público, escrito ou revisado pelo painel na ficha da
-- denúncia (aba Denúncias → Resposta pública → "O que foi relatado").
--
-- Publicações antigas ficam sem resumo e continuam no mural como estavam; o
-- backend exige o resumo a partir da próxima vez que alguém publicar.

alter table public.evaluations
  add column if not exists report_public_summary text;

alter table public.evaluations drop constraint if exists evaluations_report_public_summary_check;
alter table public.evaluations
  add constraint evaluations_report_public_summary_check
  check (report_public_summary is null or char_length(report_public_summary) between 1 and 300);

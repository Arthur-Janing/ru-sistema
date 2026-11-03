-- RF08/RF14/RF16 — quem denunciou acompanha a denúncia, sem se identificar,
-- e o mural "você falou, nós fizemos".
-- Aditiva: rodar ANTES do deploy deste código.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Ao enviar uma denúncia, o backend gera um código aleatório (60 bits,
-- XXXX-XXXX-XXXX) e mostra uma única vez para quem denunciou. Aqui fica só
-- o HMAC do código (mesmo segredo da deduplicação, utils/dedupe.ts): com o
-- banco na mão não dá para chegar ao código, e o código não diz nada sobre
-- quem denunciou. Com ele, GET /evaluations/track/:code mostra a situação,
-- as datas das mudanças e a resposta pública — nunca as anotações internas,
-- quem é o responsável ou a prioridade.
--
-- A resposta pública é escrita pelo painel (aba Denúncias). Publicada no
-- mural, aparece no app só com a categoria e essa resposta — o texto da
-- denúncia (que pode ter nome, horário, descrição de alguém) nunca sai — e
-- só enquanto a denúncia estiver resolvida.

alter table public.evaluations
  add column if not exists report_tracking_hash text,
  add column if not exists report_public_response text,
  add column if not exists report_public_response_at timestamptz,
  add column if not exists report_on_mural boolean not null default false;

alter table public.evaluations drop constraint if exists evaluations_report_public_response_check;
alter table public.evaluations
  add constraint evaluations_report_public_response_check
  check (report_public_response is null or char_length(report_public_response) between 1 and 600);

-- mural só de denúncia com resposta pública
alter table public.evaluations drop constraint if exists evaluations_report_on_mural_check;
alter table public.evaluations
  add constraint evaluations_report_on_mural_check
  check (not report_on_mural or (comment_kind = 'denuncia' and report_public_response is not null));

create unique index if not exists evaluations_report_tracking_hash_key
  on public.evaluations (report_tracking_hash)
  where report_tracking_hash is not null;

create index if not exists evaluations_report_mural_idx
  on public.evaluations (report_resolved_at desc)
  where report_on_mural;

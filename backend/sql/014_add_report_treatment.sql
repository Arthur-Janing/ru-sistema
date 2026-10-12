-- RF08/RF10/RF16 — resposta à denúncia: o admin registra a situação do
-- tratamento (recebida -> em apuração -> resolvida) e uma anotação do que foi
-- feito, fechando o ciclo que antes parava em "o admin viu a denúncia".
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Aditiva: só colunas novas (nulas) + um gatilho. Pode rodar antes do deploy;
-- o código anterior ignora as colunas. Não grava quem denunciou (RF14): só
-- quem tratou, que é um admin logado.

alter table public.evaluations
  add column if not exists treatment_status text
    check (treatment_status in ('recebida', 'em_apuracao', 'resolvida')),
  add column if not exists treatment_note text
    check (char_length(treatment_note) <= 1000),
  add column if not exists treatment_updated_by_id uuid
    references public.profiles (id) on delete set null,
  add column if not exists treatment_updated_at timestamptz;

create index if not exists evaluations_treatment_status_idx
  on public.evaluations (treatment_status)
  where treatment_status is not null;

create index if not exists evaluations_treatment_updated_by_id_idx
  on public.evaluations (treatment_updated_by_id)
  where treatment_updated_by_id is not null;

-- Denúncias já existentes começam como "recebida".
update public.evaluations
  set treatment_status = 'recebida'
  where comment_kind = 'denuncia' and treatment_status is null;

-- Toda denúncia nova nasce "recebida" (a RPC submit_evaluation_v2 não precisa
-- mudar). Comentários/elogios não têm situação.
create or replace function public.set_report_treatment_default()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.comment_kind = 'denuncia' and new.treatment_status is null then
    new.treatment_status := 'recebida';
  end if;
  return new;
end;
$$;

drop trigger if exists evaluations_set_report_treatment_default on public.evaluations;
create trigger evaluations_set_report_treatment_default
  before insert on public.evaluations
  for each row execute function public.set_report_treatment_default();

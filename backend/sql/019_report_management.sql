-- RF08/RF10/RF16 — gestão de denúncias no estilo CRM. A 014 deu a cada
-- denúncia uma situação e UMA anotação (sobrescrita a cada atualização). A
-- CIAE precisa acompanhar cada denúncia como um chamado: número de protocolo,
-- prioridade, categoria, quem é o responsável, prazo e o histórico de tudo o
-- que foi feito. Esta migration acrescenta:
--   - evaluations.report_number      protocolo sequencial (DEN-0001, …)
--   - evaluations.report_priority    baixa / media / alta / urgente
--   - evaluations.report_category    higiene, corpo estranho, qualidade…
--   - evaluations.report_assignee_id admin responsável pelo tratamento
--   - evaluations.report_first_action_at  1ª ação de um admin (tempo de resposta)
--   - evaluations.report_resolved_at      quando foi resolvida (tempo de
--     resolução — treatment_updated_at não serve mais: anotar algo depois
--     de resolver mudaria a data)
--   - report_events  linha do tempo: cada mudança de situação, prioridade,
--     categoria, responsável e cada anotação, com quem e quando
--   - RPC update_report: aplica as mudanças e grava os eventos numa transação
-- Rodar no SQL Editor do Supabase (projeto ru-sistema), DEPOIS da 018 e
-- ANTES do deploy do código que lê essas colunas.
--
-- Aditiva: o código anterior ignora as colunas novas e a tabela de eventos.
-- Continua sem gravar quem denunciou (RF14): só os admins que trataram.

-- ---------- Colunas novas ----------

create sequence if not exists public.report_number_seq;

alter table public.evaluations
  add column if not exists report_number integer,
  add column if not exists report_priority text
    check (report_priority in ('baixa', 'media', 'alta', 'urgente')),
  add column if not exists report_category text
    check (
      report_category in (
        'higiene',
        'corpo_estranho',
        'qualidade',
        'quantidade',
        'atendimento',
        'estrutura',
        'outro'
      )
    ),
  add column if not exists report_assignee_id uuid
    references public.profiles (id) on delete set null,
  add column if not exists report_first_action_at timestamptz,
  add column if not exists report_resolved_at timestamptz;

create unique index if not exists evaluations_report_number_key
  on public.evaluations (report_number)
  where report_number is not null;

create index if not exists evaluations_report_assignee_id_idx
  on public.evaluations (report_assignee_id)
  where report_assignee_id is not null;

-- ---------- Denúncias já existentes ----------

-- Protocolo na ordem de chegada (um a um: a ordem de nextval() num UPDATE
-- em lote não é garantida).
do $$
declare
  r record;
begin
  for r in
    select id from public.evaluations
    where comment_kind = 'denuncia' and report_number is null
    order by created_at, id
  loop
    update public.evaluations
      set report_number = nextval('public.report_number_seq')
      where id = r.id;
  end loop;
end;
$$;

update public.evaluations
  set report_priority = 'media'
  where comment_kind = 'denuncia' and report_priority is null;

-- Marcos de SLA a partir do que a 014 guardou: qualquer tratamento gravado
-- conta como 1ª ação; resolvida = resolvida na última atualização.
update public.evaluations
  set report_first_action_at = treatment_updated_at
  where comment_kind = 'denuncia'
    and report_first_action_at is null
    and treatment_updated_at is not null;

update public.evaluations
  set report_resolved_at = treatment_updated_at
  where comment_kind = 'denuncia'
    and treatment_status = 'resolvida'
    and report_resolved_at is null;

-- Toda denúncia nova nasce "recebida", com protocolo e prioridade média
-- (substitui o gatilho da 014, mesmo nome de função).
create or replace function public.set_report_treatment_default()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.comment_kind = 'denuncia' then
    if new.treatment_status is null then
      new.treatment_status := 'recebida';
    end if;
    if new.report_number is null then
      new.report_number := nextval('public.report_number_seq');
    end if;
    if new.report_priority is null then
      new.report_priority := 'media';
    end if;
  end if;
  return new;
end;
$$;

-- ---------- Linha do tempo ----------

create table if not exists public.report_events (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.evaluations (id) on delete cascade,
  kind text not null
    check (kind in ('situacao', 'prioridade', 'categoria', 'responsavel', 'anotacao')),
  -- valores antes/depois, como código (situação, prioridade, categoria) ou
  -- nome do admin (responsável — guardado como texto para o histórico não
  -- mudar se o perfil for renomeado ou removido)
  from_value text,
  to_value text,
  note text check (char_length(note) <= 1000),
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists report_events_evaluation_id_idx
  on public.report_events (evaluation_id, created_at);

create index if not exists report_events_actor_id_idx
  on public.report_events (actor_id)
  where actor_id is not null;

alter table public.report_events enable row level security;
-- Sem policies: só o backend (service role) lê/escreve nesta tabela.

-- O tratamento gravado pela 014 vira o primeiro evento da linha do tempo.
insert into public.report_events (evaluation_id, kind, from_value, to_value, note, actor_id, created_at)
select e.id, 'situacao', 'recebida', e.treatment_status, e.treatment_note,
       e.treatment_updated_by_id, e.treatment_updated_at
from public.evaluations e
where e.comment_kind = 'denuncia'
  and e.treatment_updated_at is not null
  and not exists (select 1 from public.report_events r where r.evaluation_id = e.id);

-- ---------- RPC de atualização ----------

-- Aplica as mudanças pedidas por um admin e grava um evento por campo que
-- mudou, tudo na mesma transação. Parâmetro null = "não mexer"; para limpar
-- categoria/responsável, p_set_* = true com valor null. A anotação vai junto
-- do evento de situação quando a situação muda; senão vira um evento
-- "anotacao" próprio.
create or replace function public.update_report(
  p_evaluation_id uuid,
  p_actor_id uuid,
  p_status text default null,
  p_priority text default null,
  p_set_category boolean default false,
  p_category text default null,
  p_set_assignee boolean default false,
  p_assignee_id uuid default null,
  p_note text default null
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.evaluations%rowtype;
  v_now timestamptz := now();
  v_changed boolean := false;
  v_old_assignee text;
  v_new_assignee text;
  v_note_used boolean := false;
begin
  select * into v_row
  from public.evaluations
  where id = p_evaluation_id and comment_kind = 'denuncia'
  for update;

  if not found then
    raise exception 'report_not_found' using errcode = 'P0002';
  end if;

  if p_set_assignee and p_assignee_id is not null and not exists (
    select 1 from public.profiles where id = p_assignee_id and role = 'admin'
  ) then
    raise exception 'invalid_assignee' using errcode = '22023';
  end if;

  -- situação
  if p_status is not null and p_status is distinct from coalesce(v_row.treatment_status, 'recebida') then
    insert into public.report_events (evaluation_id, kind, from_value, to_value, note, actor_id, created_at)
    values (p_evaluation_id, 'situacao', coalesce(v_row.treatment_status, 'recebida'), p_status, p_note, p_actor_id, v_now);
    v_note_used := p_note is not null;
    v_row.treatment_status := p_status;
    v_row.report_resolved_at := case when p_status = 'resolvida' then v_now else null end;
    v_changed := true;
  end if;

  -- prioridade
  if p_priority is not null and p_priority is distinct from coalesce(v_row.report_priority, 'media') then
    insert into public.report_events (evaluation_id, kind, from_value, to_value, actor_id, created_at)
    values (p_evaluation_id, 'prioridade', coalesce(v_row.report_priority, 'media'), p_priority, p_actor_id, v_now);
    v_row.report_priority := p_priority;
    v_changed := true;
  end if;

  -- categoria
  if p_set_category and p_category is distinct from v_row.report_category then
    insert into public.report_events (evaluation_id, kind, from_value, to_value, actor_id, created_at)
    values (p_evaluation_id, 'categoria', v_row.report_category, p_category, p_actor_id, v_now);
    v_row.report_category := p_category;
    v_changed := true;
  end if;

  -- responsável (nome guardado no evento)
  if p_set_assignee and p_assignee_id is distinct from v_row.report_assignee_id then
    select name into v_old_assignee from public.profiles where id = v_row.report_assignee_id;
    select name into v_new_assignee from public.profiles where id = p_assignee_id;
    insert into public.report_events (evaluation_id, kind, from_value, to_value, actor_id, created_at)
    values (p_evaluation_id, 'responsavel', v_old_assignee, v_new_assignee, p_actor_id, v_now);
    v_row.report_assignee_id := p_assignee_id;
    v_changed := true;
  end if;

  -- anotação solta (sem mudança de situação)
  if p_note is not null and not v_note_used then
    insert into public.report_events (evaluation_id, kind, note, actor_id, created_at)
    values (p_evaluation_id, 'anotacao', p_note, p_actor_id, v_now);
    v_changed := true;
  end if;

  if not v_changed then
    return;
  end if;

  update public.evaluations
    set treatment_status = v_row.treatment_status,
        -- treatment_note fica com a última anotação (CSV e telas antigas)
        treatment_note = coalesce(p_note, v_row.treatment_note),
        treatment_updated_by_id = p_actor_id,
        treatment_updated_at = v_now,
        report_priority = v_row.report_priority,
        report_category = v_row.report_category,
        report_assignee_id = v_row.report_assignee_id,
        report_resolved_at = v_row.report_resolved_at,
        report_first_action_at = coalesce(v_row.report_first_action_at, v_now)
    where id = p_evaluation_id;
end;
$$;

-- Só o backend (service role) chama a RPC.
revoke execute on function public.update_report(uuid, uuid, text, text, boolean, text, boolean, uuid, text)
  from public, anon, authenticated;
grant execute on function public.update_report(uuid, uuid, text, text, boolean, text, boolean, uuid, text)
  to service_role;

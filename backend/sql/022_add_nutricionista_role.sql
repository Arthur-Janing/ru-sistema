-- RF12 Gerenciamento de Usuários — papel "nutricionista" com abas liberadas
-- pelo admin. Aditiva: rodar ANTES do deploy deste código (o backend passa a
-- ler profiles.permissions em toda rota protegida).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- A nutricionista entra no mesmo painel do admin, mas só vê (e o backend só
-- deixa usar) as abas que um admin marcou para ela. Admin continua com tudo;
-- "usuario" continua sem acesso. A aba Usuários nunca é liberável: quem
-- gerencia papéis poderia liberar tudo para si mesmo.
--
-- Não mexe em privilégios: a 020 e a 021 já tiram de anon/authenticated
-- qualquer escrita em profiles, e create or replace mantém os grants de
-- update_report (só service_role executa).

-- ---------- papel ----------

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('admin', 'nutricionista', 'usuario'));

-- ---------- abas liberadas ----------

-- Códigos das abas do painel (mesmos ids do frontend). Só vale para
-- nutricionista; para admin é ignorado (admin tem todas).
alter table public.profiles
  add column if not exists permissions text[] not null default '{}';

alter table public.profiles drop constraint if exists profiles_permissions_check;
alter table public.profiles
  add constraint profiles_permissions_check check (
    permissions <@ array['dashboard', 'historico', 'denuncias', 'perguntas', 'cardapio', 'avisos']::text[]
  );

-- ---------- denúncia: nutricionista pode ser responsável ----------

-- Igual à 019, só muda quem pode ser responsável: admin ou nutricionista com
-- a aba Denúncias liberada.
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
    select 1 from public.profiles
    where id = p_assignee_id
      and (role = 'admin' or (role = 'nutricionista' and 'denuncias' = any (permissions)))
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

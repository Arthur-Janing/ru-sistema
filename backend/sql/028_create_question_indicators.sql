-- RF05/RF09 — lista de indicadores das perguntas, gerenciável no painel.
-- Pode rodar ANTES do deploy deste código: questions.indicator_id fica
-- obrigatório, mas o gatilho preenche pelo nome quando o código antigo
-- cria pergunta só com dimension.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Até a 027 o indicador ("dimension") era texto livre digitado em cada
-- pergunta: "Comida", "comida ", "Comidas" viravam três indicadores. Agora
-- o admin cadastra a lista (aba Perguntas) e cada pergunta escolhe um dela.
--
-- questions.dimension continua existindo e guardando o NOME do indicador:
-- dashboard, relatórios, CSV e validações leem essa coluna e não precisam
-- mudar. Quem a mantém em dia são os gatilhos abaixo — a pergunta copia o
-- nome do indicador escolhido, e renomear o indicador renomeia as perguntas.

create table if not exists public.question_indicators (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  position integer not null default 0,
  -- desativado some da lista de escolha; quem já usa continua usando
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- "Comida" e "comida" são o mesmo indicador
create unique index if not exists question_indicators_name_key
  on public.question_indicators (lower(name));

alter table public.question_indicators enable row level security;

-- Um indicador para cada dimensão que já existe (ignorando maiúsculas),
-- na ordem da primeira pergunta que o usa.
insert into public.question_indicators (name, position)
select min(trim(q.dimension)), min(q.position)
from public.questions q
group by lower(trim(q.dimension))
on conflict ((lower(name))) do nothing;

alter table public.questions
  add column if not exists indicator_id uuid references public.question_indicators (id);

update public.questions q
set indicator_id = i.id
from public.question_indicators i
where q.indicator_id is null
  and lower(i.name) = lower(trim(q.dimension));

alter table public.questions alter column indicator_id set not null;

create index if not exists questions_indicator_id_idx on public.questions (indicator_id);

-- A pergunta guarda o nome do indicador escolhido (questions.dimension).
-- Compatibilidade com o código anterior à 028 (que cria pergunta só com
-- dimension): sem indicator_id, usa o indicador com esse nome, criando se
-- não existir — por isso a migration pode rodar antes do deploy.
create or replace function public.questions_sync_dimension()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.indicator_id is null and new.dimension is not null then
    insert into public.question_indicators (name, position)
    values (
      trim(new.dimension),
      (select coalesce(max(position), 0) + 10 from public.question_indicators)
    )
    on conflict ((lower(name))) do nothing;

    select i.id into new.indicator_id
    from public.question_indicators i
    where lower(i.name) = lower(trim(new.dimension));
  end if;

  select i.name into new.dimension
  from public.question_indicators i
  where i.id = new.indicator_id;
  -- mesmo erro da FK (o backend responde 400 "indicador inexistente")
  if not found then
    raise exception 'indicador % não existe', new.indicator_id
      using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists questions_sync_dimension on public.questions;
create trigger questions_sync_dimension
  before insert or update of indicator_id, dimension on public.questions
  for each row execute function public.questions_sync_dimension();

-- Renomear o indicador renomeia as perguntas que o usam (o código da
-- pergunta não muda, então o histórico continua ligado).
create or replace function public.question_indicators_sync_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.questions
  set dimension = new.name
  where indicator_id = new.id;
  return new;
end;
$$;

drop trigger if exists question_indicators_sync_name on public.question_indicators;
create trigger question_indicators_sync_name
  after update of name on public.question_indicators
  for each row
  when (old.name is distinct from new.name)
  execute function public.question_indicators_sync_name();

-- Funções de gatilho não são RPC, mas toda função nova nasce executável por
-- PUBLIC (ver sql/README.md): fecha do mesmo jeito que as outras.
revoke execute on function public.questions_sync_dimension() from public, anon, authenticated;
revoke execute on function public.question_indicators_sync_name() from public, anon, authenticated;

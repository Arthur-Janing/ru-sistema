-- RF08/RF09 — temas dos comentários, por regras locais (palavras-chave).
-- Aditiva: rodar ANTES do deploy deste código.
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- Ninguém lê centenas de comentários um por um. O backend classifica cada
-- comentário do período pelos temas abaixo (backend/src/utils/themes.ts):
-- sem acento e sem diferenciar maiúsculas, e cada palavra-chave casa com o
-- começo de uma palavra ("salgad" pega "salgado" e "salgada"; frases como
-- "sem sal" também valem). Por isso as palavras curtas que começam outras
-- ("dura" → "durante") entram como frase ("carne dura", "muito dura").
-- Nenhum texto sai do sistema — decisão do projeto (11/2026): sem serviço
-- de IA externo, sem questão de LGPD.
-- Limite conhecido: não entende negação ("não estava frio" conta como
-- temperatura) nem ironia. Os temas e palavras são editáveis no painel
-- (aba Perguntas).

create table if not exists public.comment_themes (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (char_length(label) between 2 and 40),
  -- já normalizadas (minúsculas, sem acento) pelo backend
  keywords text[] not null default '{}'
    check (cardinality(keywords) <= 40),
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.comment_themes enable row level security;

insert into public.comment_themes (label, keywords, position) values
  ('Temperatura', array['fria', 'frio', 'gelad', 'morna', 'morno', 'esfri', 'temperatura', 'quente demais'], 10),
  ('Sal e tempero', array['salgad', 'sem sal', 'insoss', 'tempero', 'sem gosto', 'sem sabor', 'apimentad', 'sal demais'], 20),
  ('Ponto do preparo', array['cru', 'mal passad', 'passou do ponto', 'queimad', 'muito dura', 'carne dura', 'dura demais', 'duro', 'borrachud', 'empapad', 'encruad', 'oleos', 'gordurent'], 30),
  ('Fila e espera', array['fila', 'demor', 'espera', 'lotad', 'cheio'], 40),
  ('Limpeza e higiene', array['sujo', 'suja', 'sujeira', 'limpeza', 'cabelo', 'mosca', 'barata', 'inseto', 'bandeja', 'talher', 'higien'], 50),
  ('Atendimento', array['atendimento', 'atendente', 'funcionari', 'grosse', 'mal educad', 'educad', 'simpatic'], 60),
  ('Quantidade', array['pouc', 'porcao', 'acabou', 'faltou', 'repetir', 'quantidade', 'nao tinha'], 70),
  ('Variedade e opções', array['variedade', 'repetitiv', 'sempre a mesma', 'sempre o mesmo', 'opcao', 'opcoes', 'vegetarian', 'vegan'], 80),
  ('Elogio', array['otim', 'excelente', 'delicios', 'parabens', 'gostei', 'maravilh', 'muito bom', 'muito boa', 'saboros', 'perfeit'], 90)
on conflict (label) do nothing;

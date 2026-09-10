# Decisões Técnicas

Resumo das decisões não óbvias do projeto e por quê — material de apoio para
justificar escolhas de engenharia na apresentação, não só mostrar o código
pronto.

## Supabase + Express em vez de só Supabase

Dava para usar só Supabase: Postgres + Auth + RLS, com o frontend falando
direto com o banco via chave anônima. Optamos por manter um backend Express
no meio. Motivos completos em
[arquitetura.md](arquitetura.md#por-que-existe-uma-camada-de-backend-entre-o-frontend-e-o-supabase):
requisito da disciplina (Lista de Materiais pede backend separado), regra de
negócio centralizada e testável por fora do SQL, e uma superfície de ataque
menor (só o backend fala com o Supabase).

## RLS como defesa em profundidade, mesmo usando service role

O backend acessa o Supabase com a `SUPABASE_SERVICE_ROLE_KEY`, que **ignora**
Row Level Security — então, na prática, RLS não está protegendo nada hoje.
Mesmo assim, todas as tabelas (`profiles`, `menu_entries`, `reviews`) têm RLS
ligado e policies definidas (ver `backend/sql/*.sql`).

Por quê: é defesa em profundidade. Se um dia a chave anônima passar a ser
usada em algum lugar (ex.: um script de debug, uma integração nova, um bug
que vaze a chave errada para o frontend), o RLS ainda impede leitura/escrita
indevida naquele cenário. Custa pouco (algumas linhas de SQL por tabela) e
reduz o dano de um erro de configuração futuro — em vez de depender só de
"o backend está certo hoje" como única camada de proteção.

## `unique(date, meal)` + upsert, em vez de checar existência antes de gravar

`menu_entries` tem uma constraint `unique (date, meal)`, e
`POST /menu` sempre faz `upsert(..., { onConflict: 'date,meal' })` — nunca um
`select` para checar se já existe antes de decidir entre `insert`/`update`.

Por quê: RF01 (Cadastro) e RF02 (Atualização) viraram, na prática, o mesmo
endpoint. Um "select-then-write" manual teria uma race condition (dois
admins salvando o cardápio do mesmo dia/refeição ao mesmo tempo) e exigiria
mais código para decidir insert vs. update. O upsert delega essa garantia
para a constraint do banco: sempre existe no máximo uma entrada por
`(date, meal)`, ponto.

## Bug do cliente Supabase compartilhado em `signInWithPassword`

Achado durante a implementação de `POST /auth/login`: o cliente Supabase
usado no resto do backend (`lib/supabase.ts`, com a service role key) guarda
a sessão resultante de `signInWithPassword`/`signUp`/`setSession` em memória
**mesmo com `persistSession: false`** — e passa a anexar essa sessão em
requisições seguintes feitas pelo **mesmo cliente**.

Isso quebra silenciosamente o bypass de RLS: depois de um login, todas as
queries seguintes feitas por aquele cliente passariam a rodar como o papel
`authenticated` daquele usuário (sujeitas a RLS), em vez de `service_role` —
sem erro nenhum, só resultados incompletos/vazios em produção, difícil de
notar em teste manual rápido.

**Correção:** `login()` usa um cliente descartável separado, criado com a
chave anônima (`createUserAuthClient()` em `lib/supabase.ts`), isolado do
cliente de service role. A sessão do usuário fica confinada a esse cliente
temporário e nunca contamina o cliente privilegiado usado no resto do
backend. `signup()` também não precisa desse cuidado porque usa
`supabase.auth.admin.createUser()` (API administrativa, não autentica o
cliente que a chama).

Regra prática daqui pra frente: **nunca** chamar `signInWithPassword`,
`signUp` ou `setSession` no cliente `supabase` exportado de `lib/supabase.ts`
— sempre via `createUserAuthClient()`.

## Estrutura em camadas no backend (routes → controllers → services)

`backend/src` começou com toda a lógica dentro das rotas (`routes/menu.ts`
fazendo validação, regra de negócio e chamada ao Supabase no mesmo arquivo).
Foi reorganizado em camadas — rotas só declaram o endpoint e chamam o
controller; controllers validam input e formatam a resposta HTTP; services
concentram a regra de negócio e as chamadas ao Supabase.

Por quê: o time é uma dupla trabalhando em paralelo. Com tudo dentro de
`routes/`, qualquer mudança de regra de negócio ou de validação mexe no
mesmo arquivo que define o endpoint — aumenta a chance de dois PRs
simultâneos colidirem no mesmo arquivo. Separar em camadas também deixa a
regra de negócio testável isoladamente (sem precisar subir o Express e
montar um request HTTP) e facilita mostrar a arquitetura na apresentação sem
precisar ler 150 linhas de um arquivo só.

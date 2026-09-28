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

## Backup do banco via GitHub Actions, em vez de backup automático do Supabase

O Supabase só oferece backup automático (diário + point-in-time recovery) a
partir do plano **Pro**; no plano **Free**, usado neste projeto, não existe
backup gerenciado pela plataforma. Como o RNF de backup/confiabilidade não
pode depender de um upgrade pago, a solução foi trazer o backup para o
próprio repositório: [`.github/workflows/backup-database.yml`](../.github/workflows/backup-database.yml)
roda `pg_dump` uma vez por dia (agendado via `schedule`, mais
`workflow_dispatch` para rodar manualmente quando quiser) e publica o dump
gerado como **artifact do GitHub Actions** — sem custo adicional, já que não
há um bucket de armazenamento externo (S3, R2, etc.) configurado para o
projeto.

Trade-offs conscientes dessa escolha, para deixar claro que não é "backup de
verdade" no sentido de alta disponibilidade:

- Artifacts do GitHub Actions expiram pela retenção padrão do repositório
  (normalmente 90 dias) — não é um arquivamento de longo prazo. Suficiente
  para o horizonte de um projeto de disciplina, mas não para produção real
  sem revisão.
- É um backup lógico (`pg_dump`), não point-in-time recovery — restaura o
  estado do momento em que o dump foi tirado, não um instante arbitrário
  entre dois dumps.
- A connection string do Postgres (`SUPABASE_DB_URL`) precisa estar
  cadastrada como **secret** do repositório (Settings → Secrets and
  variables → Actions) — nunca commitada no código. Sem esse secret
  configurado, o workflow falha explicitamente (ver o step "Gera o dump do
  banco" no workflow) em vez de rodar silenciosamente sem backup.

### Como restaurar a partir de um dump baixado

1. No GitHub, abrir a aba **Actions** → o workflow **Backup do banco
   (Supabase)** → a execução (run) do dia desejado → baixar o artifact
   listado em "Artifacts" (um `.zip` contendo o arquivo `.dump`).
2. Ter o `pg_restore` disponível localmente (pacote `postgresql-client` no
   Linux, `libpq` via Homebrew no Mac, ou rodar via Docker com a imagem
   `postgres`).
3. Ter a connection string do projeto Supabase de destino (o mesmo projeto,
   em caso de perda de dados, ou um projeto novo em caso de recuperação de
   desastre) — Project Settings → Database → Connection string → URI.
4. Restaurar:

   ```bash
   pg_restore \
     --no-owner --no-privileges \
     --clean --if-exists \
     -d "postgresql://postgres:<senha>@<host>:5432/postgres" \
     caminho/para/ru-sistema-AAAA-MM-DD.dump
   ```

   `--clean --if-exists` derruba os objetos existentes antes de recriá-los a
   partir do dump (evita erros de "already exists"); `--no-owner
--no-privileges` evita falhas de permissão quando o dono das tabelas no
   projeto de origem não é o mesmo usuário do projeto de destino.

5. Conferir no painel do Supabase (Table Editor) que os dados voltaram, e
   reaplicar migrations mais novas que o dump (ver `backend/sql/`) se
   alguma tiver sido criada depois da data do backup restaurado.

## Hospedagem: Vercel para frontend e backend, em vez de Railway/Render para a API

A proposta original (ver [CLAUDE.md](../CLAUDE.md)) sugeria backend em
Railway/Render e frontend na Vercel — dois provedores. Trocamos para
hospedar os dois na Vercel.

Motivo: desde agosto de 2026 a Vercel suporta **Express com zero
configuração** — basta um arquivo `app`/`index`/`server` (`.js`/`.ts`) na
raiz do projeto ou em `src/` que exporte o app Express (`export default
app`), sem pasta `api/` nem `vercel.json` ([Express on Vercel](https://vercel.com/docs/frameworks/backend/express)).
`backend/src/index.ts` já se encaixa nessa convenção (raiz do projeto
Vercel apontada para `backend/`, arquivo em `src/index.ts`) — foi só
ajustado para não chamar `app.listen()` quando `VERCEL` estiver definido
(setado automaticamente pela plataforma) e sempre exportar `app` como
default export; localmente (`npm run dev`, via `ts-node-dev`) continua
chamando `app.listen()` normalmente.

Vantagens de consolidar num único provedor: uma conta/dashboard só para
gerenciar variáveis de ambiente e deploys dos dois apps, preview
deployments também para o backend a cada PR, e rollback instantâneo
igual em produção — sem precisar manter chaves/configuração duplicadas em
dois provedores diferentes para o mesmo projeto de disciplina.

**Detalhe importante para quem for configurar o deploy:** o mecanismo
"zero-config" da Vercel compila e empacota o `backend/src/index.ts`
diretamente (é o próprio bundler da Vercel que faz isso) — ele **não**
depende do nosso `npm run build` (`tsc`, que gera `backend/dist/`). Rodar
`tsc` continua útil localmente e no CI para checagem de tipos, mas não é
o que a Vercel efetivamente publica; não é necessário (nem esperado)
configurar a Vercel para rodar `tsc` ou apontar para `dist/index.js` — o
Root Directory do projeto Vercel deve ser `backend/`, sem Build Command
customizado, para não atrapalhar a detecção automática.

## Camada institucional UFSC (azul oficial) sobre a paleta do protótipo

O redesign visual inicial (branch `feature/redesign-ui-frontend`) manteve 100%
a paleta herdada do protótipo (papel/mostarda/verde/vermelho, estilo "quadro
de cardápio de refeitório"). Num segundo pedido explícito — "mais premium,
considerando que é para uma universidade federal" — decidimos incorporar a
identidade institucional real da UFSC por cima dessa base, em vez de só
polir a execução dentro da paleta antiga (as duas opções foram apresentadas
ao usuário, que escolheu incorporar a identidade da UFSC).

**Como validamos a cor institucional**, já que o manual de marca oficial
(PDF em `identidade.ufsc.br`) não teve o Pantone/CMYK exato extraível por
aqui:

- O snippet de busca do manual cita a cor primária como CMYK aproximado
  `C=100 M=69` (sem o K completo).
- Baixamos o CSS público servido em `identidade.ufsc.br` **e** `ru.ufsc.br`
  (o site oficial do próprio Restaurante Universitário) — os dois usam o
  mesmo tema WordPress institucional (`brasilGovInterno`) e o mesmo azul
  aparece como cor dominante nos dois: **`#004F80`**. A conversão do CMYK do
  manual bate no canal G (`255 × (1 − 0,69) ≈ 79 = 0x4F`), o que reforça que
  é o mesmo azul, não coincidência.
- Tratamos `#004F80` como valor de trabalho confiável (dois domínios oficiais
  independentes, mesma cor, coerente com o CMYK parcial do manual), mas
  documentamos que não é o Pantone exato do manual — se alguém tiver acesso
  ao PDF completo, vale conferir `frontend/src/index.css` (`--color-ufsc-blue`).

**Divisão de papéis na paleta**, para não virar uma sopa de cores:

- **Azul institucional** (`--color-ufsc-blue` e variantes): "chrome" do
  sistema — barra de identificação institucional, cabeçalho, botão primário,
  item de navegação/aba ativa, foco de teclado. Comunica "isto é um sistema
  oficial de universidade federal".
- **Mostarda/verde/vermelho** (paleta original): continuam como a
  personalidade do RU — estrelas de avaliação, badges de café/almoço/jantar (o café da manhã ganhou um marrom próprio,
  `--color-coffee`, pelo mesmo motivo — não usar azul em refeição),
  sucesso/erro. Não foram substituídos por azul nesses usos porque
  descaracterizaria a identidade "quadro de cardápio" que é parte do
  requisito original (ver CLAUDE.md).

**Rodapé institucional**: adicionamos `Footer.tsx` citando o vínculo real do
RU à Pró-Reitoria de Permanência e Assuntos Estudantis (PRAE) — confirmado
via busca (`prae.ufsc.br/restaurante-universitario/`) — e o endereço do
campus principal (Campus Universitário Reitor João David Ferreira Lima,
Trindade, Florianópolis/SC — endereço público, não inventado). Também
incluímos, no mesmo rodapé, um aviso discreto de que o sistema é um
protótipo acadêmico (disciplina de Engenharia de Software) e não um canal
oficial de comunicação da UFSC — consciente de que, quanto mais a identidade
visual se aproxima da oficial, mais importa deixar claro que não é
operado pela universidade, para não confundir um usuário real do RU que
eventualmente chegue nesse deploy.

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

## Rate limiting em memória (`express-rate-limit`), sem store distribuído

`POST /reviews` é pública (RF14 aceita envio anônimo) e `POST
/auth/login`/`signup`/`forgot-password`/`reset-password` também não exigem
nada além de um e-mail — nenhuma delas tinha qualquer limite de taxa até
esta rodada, então um script conseguia spammar avaliações falsas (contamina
o dashboard gerencial, RF09/RF11) ou tentar força bruta de senha sem
nenhuma fricção. Adicionado `express-rate-limit`
(`backend/src/middleware/rateLimit.ts`): 10 requisições/15 min por IP nas
rotas de auth, 20/hora nas avaliações.

Trade-off consciente: o store padrão da lib é em memória, por instância do
processo Node. Na Vercel (Fluid Compute reaproveita instâncias entre
requisições, mas ainda existem múltiplas instâncias em paralelo sob carga)
isso não é um limite global perfeitamente distribuído — na pior hipótese,
um atacante batendo em instâncias diferentes consegue mais tentativas do
que o limite nominal. Um store compartilhado (Redis/Upstash) resolveria
isso de vez, mas é infraestrutura extra que não se justifica na escala de
um RU de uma unidade para o MVP da disciplina; mesmo imperfeito, o limite
por instância já corta os scripts de abuso mais simples (que são o cenário
realista aqui), então o custo-benefício não fechou para adicionar mais uma
peça de infra agora. Fica documentado como próximo passo caso o volume real
justifique.

Detalhe de configuração: `app.set('trust proxy', 1)` em `backend/src/index.ts`
é necessário para o `express-rate-limit` (que usa `req.ip`) enxergar o IP
real do cliente em vez do IP do proxy da Vercel — sem isso, todas as
requisições pareceriam vir do mesmo IP e o rate limit afetaria todo mundo
junto.

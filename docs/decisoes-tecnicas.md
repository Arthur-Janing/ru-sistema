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
Mesmo assim, todas as tabelas (`profiles`, `menu_entries`, `questions`, `evaluations` e as auxiliares) têm RLS
ligado e policies definidas (ver `backend/sql/*.sql`).

Por quê: é defesa em profundidade. Se um dia a chave anônima passar a ser
usada em algum lugar (ex.: um script de debug, uma integração nova, um bug
que vaze a chave errada para o frontend), o RLS ainda impede leitura/escrita
indevida naquele cenário. Custa pouco (algumas linhas de SQL por tabela) e
reduz o dano de um erro de configuração futuro — em vez de depender só de
"o backend está certo hoje" como única camada de proteção.

**Policy filtra linha, não coluna (correção de 10/2026, `sql/020`).** A
policy "usuário atualiza o próprio perfil" (`sql/001`) foi escrita para o
usuário mudar só o próprio nome, mas o Supabase dá a `anon`/`authenticated`
UPDATE em todas as colunas: qualquer conta criada em "Criar conta" (o
cadastro público, que existiu até 10/2026 — ver a seção "Segurança em
camadas" no fim) podia
mandar `{"role": "admin"}` para a própria linha de `profiles` direto no
PostgREST (chave anônima + o próprio token) e virar admin. A `020` tira o
UPDATE da tabela e devolve só `UPDATE (name)`. Regra para policies novas de
escrita: conferir também o privilégio por coluna, não só a condição da
policy.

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
backend. `inviteUser()` não precisa desse cuidado porque usa
`supabase.auth.admin.inviteUserByEmail()` (API administrativa, não
autentica o cliente que a chama).

Regra prática daqui pra frente: **nunca** chamar `signInWithPassword`,
`signUp` ou `setSession` no cliente `supabase` exportado de `lib/supabase.ts`
— sempre via `createUserAuthClient()`.

## Renovação da sessão do admin (refresh_token), em vez de deslogar em 1 hora

O access_token do Supabase Auth vence em 1 hora. Até a correção
(10/2026) o frontend guardava só ele: depois de uma hora no painel, toda
ação dava "Token inválido ou expirado" e o painel continuava aberto —
o admin perdia o cardápio que estava digitando sem entender por quê.

**Correção:** `POST /auth/login` devolve também o `refresh_token`, e
`POST /auth/refresh` troca ele por uma sessão nova (mesmo cliente
descartável do login — ver seção anterior). No frontend, `lib/api.ts`
renova sozinho num 401 de requisição autenticada e repete a requisição,
com uma única renovação em andamento por vez (o Supabase invalida o
refresh_token usado; duas renovações paralelas com o mesmo token fariam a
segunda falhar). Só quando o refresh também não vale (401) a sessão é
limpa e o `AuthProvider` desloga com "Sua sessão expirou. Entre novamente."
— 503/falha de rede mantém os tokens, porque podem voltar a valer.

Não entra no `authLimiter` do login: um painel aberto renova uma vez por
hora e um refresh_token não é adivinhável por força bruta; o limiter
poderia travar justamente quem já está logado.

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
- O dump deixa de fora os **dados** das tabelas de sessão e token do
  Supabase Auth (`auth.refresh_tokens`, `auth.sessions`,
  `auth.one_time_tokens`...) e o log de login (`auth.audit_log_entries`, com
  IPs e e-mails): um refresh_token dentro do dump valia como credencial. A
  estrutura dessas tabelas continua lá; depois de restaurar, cada pessoa só
  precisa entrar de novo. As contas (`auth.users`, com hash de senha) e
  todos os dados do app continuam no dump.
- Com o secret `BACKUP_PASSPHRASE` cadastrado, o dump é criptografado com
  gpg (AES-256) antes de virar artifact (`.dump.gpg`): baixado sozinho, não
  serve para nada. Sem o secret, sobe sem criptografia e o job deixa um
  aviso. Protege se o repositório ficar público (artifacts de repositório
  público ficam visíveis para qualquer conta do GitHub) ou se a conta de
  alguém com acesso for invadida. **A senha precisa estar guardada também
  fora do GitHub** — sem ela, nenhum backup criptografado restaura.

### Como restaurar a partir de um dump baixado

1. No GitHub, abrir a aba **Actions** → o workflow **Backup do banco
   (Supabase)** → a execução (run) do dia desejado → baixar o artifact
   listado em "Artifacts" (um `.zip` contendo o arquivo `.dump`, ou
   `.dump.gpg` se estiver criptografado). Se for `.dump.gpg`, descriptografar
   antes (pede a senha do `BACKUP_PASSPHRASE`):

   ```bash
   gpg --decrypt --output ru-sistema-AAAA-MM-DD.dump ru-sistema-AAAA-MM-DD.dump.gpg
   ```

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

A proposta original (ver [visao-geral.md](visao-geral.md)) sugeria backend em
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
default export; localmente (`npm run dev`, via `tsx watch`) continua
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
  personalidade do RU — destaques, badges de café/almoço/jantar (o café da manhã ganhou um marrom próprio,
  `--color-coffee`, pelo mesmo motivo — não usar azul em refeição),
  sucesso/erro. Não foram substituídos por azul nesses usos porque
  descaracterizaria a identidade "quadro de cardápio" que é parte do
  requisito original (ver visao-geral.md).

**Rodapé institucional**: `Footer.tsx` cita o RU do **Campus Araranguá**
como serviço da Pró-Reitoria de Permanência e Assuntos Estudantis (PRAE),
acompanhado pela Coordenadoria de Serviços Integrados de Apoio ao Estudante
(CIAE), e o endereço da unidade Jardim das Avenidas (Rod. Gov. Jorge
Lacerda, 3201, Jardim das Avenidas, Araranguá/SC, CEP 88906-072). Tudo
conferido em `ara.ufsc.br` e `ara.ufsc.br/ciae` ("A PRAE disponibiliza no
Campus de Araranguá o serviço de Restaurante Universitário"). A primeira
versão citava o campus de Florianópolis; mudou quando o projeto passou a
atender o pedido da CIAE de Araranguá. A mesma página informa que o RU de
Araranguá funciona todos os dias, inclusive sábados, domingos e feriados —
por isso a semana do cardápio (`lib/dates.ts`, `weekRange`) vai de segunda
a domingo e a sugestão de refeição da tela Avaliar não pula fim de semana.
Também
incluímos, no mesmo rodapé, um aviso discreto de que o sistema é um
protótipo acadêmico (disciplina DEC0013 – Projeto Integrador I, Engenharia de Computação) e não um canal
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

`POST /evaluations` (antes `POST /reviews`) é pública (RF14 aceita envio anônimo) e `POST
/auth/login`/`forgot-password`/`reset-password` (e o antigo `signup`) também não exigem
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

## Avaliação contínua por dimensões (documento da CIAE)

A nota única de 1 a 5 (tabela `reviews`) foi substituída pelo modelo pedido
pela CIAE (Campus Araranguá): várias dimensões, respostas em escala
Ótimo…Péssimo ou Sim/Não, e motivos obrigatórios quando a resposta é
negativa. Migration `007_create_evaluations.sql`; a tabela antiga sai em
`008_drop_reviews.sql`, que só deve rodar **depois do deploy** deste código
(ela aborta sozinha se ainda houver dados em `reviews`).

**Perguntas em tabela, não em código.** `questions` e `question_reasons`
são editáveis pela aba Perguntas do painel. O documento pede isso
explicitamente ("sem que seja necessário alterar o código toda vez") por
sustentabilidade: a metodologia vai mudar com o uso e com o contrato do RU.
Duas regras protegem o histórico:

- **Pergunta não se apaga, se desativa** (`on delete restrict` nas
  respostas). Uma pergunta desativada some do formulário, mas continua nos
  relatórios do período em que foi respondida.
- **O código não muda depois de criado.** O texto pode ser ajustado
  (corrigir redação) e, desde a migration 018, o tipo de resposta também —
  ver "Tipos de resposta configuráveis" abaixo. Trocar o _sentido_ de uma
  pergunta continua pedindo outra pergunta (e desativar a antiga), para a
  série histórica não misturar coisas diferentes.

**Tipos de resposta configuráveis (`018_answer_types.sql`).** No começo o
formato da resposta era fixo em código: `kind = 'escala'` (Ótimo…Péssimo) ou
`'sim_nao'` (com `negative_answer` por pergunta). A CIAE pediu poder criar
outros formatos e trocar o formato de perguntas já existentes sem mexer em
código. Agora o formato é dado — `answer_types` (nome) + `answer_options`
(rótulo, **pontuação** usada nas médias, **indica problema** que abre os
motivos e conta como negativa, ativa/inativa), editável na aba Perguntas
(seção "Tipos de resposta", `AdminAnswerTypes.tsx`, rotas `/answer-types`).
Vêm de fábrica: Ótimo a Péssimo, Sim/Não nas duas polaridades, Nota de 1 a
5, Concordância, Frequência e Quantidade da porção.

- **A resposta guarda a opção, não o texto.** `evaluation_answers.option_id`
  (FK) substitui o `value` fixo. Por isso o admin pode trocar o tipo de uma
  pergunta: cada resposta antiga continua apontando para a opção (e a
  pontuação) que valia quando foi dada; o histórico e o CSV mostram o rótulo
  certo, e o relatório agrega por id de opção. O painel avisa que, se as
  faixas de pontuação forem diferentes, a média do período mistura as duas.
- **Opção com resposta não se apaga, se desativa**; tipo em uso por alguma
  pergunta não se apaga (`on delete restrict`). Mesma regra das perguntas.
- **Todo tipo mantém pelo menos 2 opções ativas e não repete texto**
  (10/2026). Desativar/apagar a penúltima ativa deixava a pergunta com uma
  opção só — ou nenhuma, e uma pergunta obrigatória desse tipo travava o
  envio de qualquer avaliação; o backend recusa (400), e texto igual ao de
  outra opção do tipo é 409. Como o painel salva cada mudança numa chamada
  e o servidor confere as regras a cada uma, o editor ordena as chamadas:
  primeiro o que não muda as contagens, depois inclusões e exclusões
  intercaladas (antes as exclusões iam primeiro e trocar uma opção de um
  Sim/Não era recusado), por último as desativações.
- **Como ler a média vem da faixa do tipo**, não de um `kind`: faixa de até
  1 ponto (Sim/Não, 0–1) vira "% sem problema"; maior (1–5) vira "média de
  1 a 5". A faixa bom/atenção/ruim usa o mesmo corte proporcional (≥ 75 %
  da faixa bom, ≥ 50 % atenção) em qualquer escala (`lib/evaluation.ts`,
  `resultTone`). As cores da distribuição seguem a posição da pontuação na
  faixa, e opção que indica problema nunca fica verde.

**Momento da resposta ≠ refeição avaliada.** `evaluations.created_at` é
quando a pessoa respondeu; `meal_date` + `meal` é a refeição que ela está
avaliando. O app sugere a refeição mais provável pela hora do dia (antes de
10h café, antes de 16h almoço, depois jantar — `lib/evaluation.ts`,
`mealForHour`), mas a pessoa confirma ou escolhe outra. "Hoje" é calculado
no fuso `America/Sao_Paulo` no backend (`utils/dates.ts`): a Vercel roda em
UTC, e depois das 21h o "hoje" em UTC já seria o dia seguinte.

**Janela retroativa — padrão de 3 dias, a validar com a CIAE.** Guardada em
`app_settings` e editável no painel (0 a 30 dias). Três dias cobre "almocei
na terça e lembrei na quarta" e o fim de semana, sem deixar a percepção ficar
distante demais da refeição.

**Anonimato e avaliações repetidas — decidido com o projeto (10/2026):
totalmente anônima, com limite de 3 avaliações por dia por aparelho e um
teto por rede.** O documento deixava em aberto entre "completamente
anônima" e "autenticação sem vincular identidade"; ficou a primeira. Três
camadas, nenhuma delas grava quem avaliou:

- **Nada que identifique a pessoa é gravado** na avaliação — nem `user_id`,
  nem IP em texto puro, nem o id do aparelho. Isso atende o princípio do
  documento ("coletar somente os dados necessários") e simplifica a LGPD:
  sem dado pessoal, não há o que pedir para apagar. A opção "enviar
  identificada" do modelo antigo saiu, porque não serve à finalidade da
  avaliação.
- **Barreira por refeição:** o navegador guarda um id aleatório do
  aparelho; o backend grava só um HMAC dele (`dedupe_key`, segredo no
  servidor) e o banco tem `unique (dedupe_key, meal_date, meal)` — uma
  avaliação por refeição por aparelho. Se a pessoa estiver logada, a chave
  é derivada da conta, o que é mais forte (não muda ao limpar o navegador).
- **Barreira por dia, por aparelho (ou conta):** 3 avaliações por dia,
  independente da refeição. `evaluation_daily_limits` (sql/017) guarda
  `(chave hasheada, dia, contador)`; a chave é o mesmo HMAC do
  `dedupe_key` (`d:…` aparelho, `u:…` conta), então nada em texto puro.
  `check_and_increment_daily_limit` incrementa e checa numa única operação
  atômica, pra duas requisições da mesma chave ao mesmo tempo não passarem
  as duas. Checado logo depois da validação de input e antes de subir
  qualquer foto, pra não desperdiçar upload numa avaliação que vai ser
  recusada.
- **Teto por dia, por rede (IP):** mesma tabela e função, com a chave
  `ip:…` (`utils/dedupe.ts`, `ipHashKey` — o IP nunca é gravado em texto
  puro) e um limite bem maior (padrão 30/dia). Só serve pra cortar spam
  saindo de um ponto só; não é o limite do uso normal. Complementa, sem
  substituir, o rate limit genérico de 20/hora (`middleware/rateLimit.ts`)
  que continua na rota: esse é em memória e barato (não toca o banco),
  primeira barreira contra um script disparando requisições.

  Quando a avaliação **não** é gravada depois do incremento (refeição já
  avaliada → 409, upload de foto ou RPC que falhou, ou a rede no teto
  depois do aparelho já ter consumido a vaga), `release_daily_limit`
  devolve a(s) vaga(s). Sem isso, dois reenvios da mesma refeição — o caso
  típico de um refresh depois de erro de rede — gastavam a cota do dia e a
  pessoa não conseguia mais avaliar a terceira refeição. Mantém o
  incremento-antes-de-gravar (atômico, sem janela de corrida) e só desfaz
  nos caminhos de falha.

Histórico: a primeira versão (sql/012 e 013, 10/2026) tinha **só** o limite
por IP, de 3/dia. Na prática isso limitava a rede, não a pessoa: todo mundo
no Wi-Fi do campus sai pra internet com um único IP público, então três
pessoas avaliavam e a quarta era barrada "para esta rede" — o servidor não
tem como ver o IP interno de cada aparelho. A 017 move o limite de 3 pro id
do aparelho (que o navegador já mandava pra deduplicação por refeição) e
deixa o IP só como teto frouxo. Os dois números são ajustáveis por variável
de ambiente (`EVALUATIONS_PER_DEVICE_PER_DAY`, `EVALUATIONS_PER_IP_PER_DAY`
— ver `backend/.env.example`), sem redeploy de código.

**Tetos por IP do tamanho do campus (11/2026).** Mesmo "frouxos", os tetos
por IP ainda eram pequenos para o lançamento a mais de 1.000 alunos: 30 por
dia (no banco, sql/017) e 20 por hora (`evaluationsLimiter`, na memória da
instância). Com o Wi-Fi do campus saindo por um IP só, o 21º aluno da rede
numa hora recebia "Muitas avaliações enviadas", e da 31ª avaliação em diante o
campus inteiro ficava bloqueado até o dia seguinte — só quem estava no 4G
avaliava. Os padrões passaram a **3.000 por dia** (RU inteiro, até 3
refeições) e **500 por hora** (pico do almoço), o da hora também ajustável
(`EVALUATIONS_PER_IP_PER_HOUR`). O limite que segura cada pessoa continua o
por aparelho (3/dia) e a deduplicação por refeição. Custo assumido: um script
saindo de um IP só, trocando o id do aparelho a cada envio, consegue até 500
avaliações falsas por hora antes de ser barrado — ficam identificáveis no
banco (mesmo hash de IP) e removíveis; um teto por IP mais apertado puniria o
uso legítimo do campus, que é o caso comum. Se a variável
`EVALUATIONS_PER_IP_PER_DAY` estiver cadastrada na Vercel com o valor antigo,
ela vence o padrão do código — conferir em Settings → Environment Variables.

Limitação honesta e assumida: o id do aparelho vive no navegador. Limpar os
dados do site, usar aba anônima ou outro navegador gera um id novo e, com
ele, outra cota de 3 — quem quiser burlar consegue; o teto por rede e o
rate limit por hora só limitam o volume disso. Login obrigatório resolveria,
mas depende de integração com a conta institucional da UFSC, autorizada pela
área de TI (fora do alcance deste projeto); a estrutura já comporta —
bastaria exigir token em `POST /evaluations`, e a cota passa a ser por conta
(`u:…`) automaticamente.

Segredo do HMAC: `EVALUATION_HASH_SECRET` (opcional, usado pelos dois
hashes — aparelho/conta e IP). Sem ele, o backend deriva um segredo da
service role key, para o deploy não exigir variável nova. Trocar o segredo
"zera" a deduplicação e os limites diários acumulados — não expõe nada.

**Prazo de guarda — a decidir.** O documento pede definir "tempo de
armazenamento das informações". Como as avaliações não têm dado pessoal, o
risco está nos textos livres (comentário e detalhe), onde alguém pode
escrever um nome. Proposta para discutir com a CIAE: manter respostas
estruturadas indefinidamente (são o histórico que o projeto quer) e apagar
os textos livres depois de um prazo (ex.: 2 anos). Ainda não implementado —
depende dessa decisão. Enquanto isso, o formulário avisa para não escrever
dados pessoais.

**Motivos das dimensões.** Os motivos de Comida e Cardápio vieram do
documento; os de Limpeza, Mesas, Atendimento, Tempo de espera e Experiência
geral são sugestões nossas para a primeira versão — todos editáveis no
painel, e vale revisá-los com a CIAE e com o Termo de Referência do
contrato.

**Gravação atômica via RPC.** A avaliação, suas respostas e os motivos são
gravados pela função `submit_evaluation` numa única transação — com três
inserts separados pela API, uma falha no meio deixaria uma avaliação pela
metade contando no dashboard. A validação de regra de negócio continua no
backend (`services/evaluation-rules.ts`, funções puras e testadas); a
função SQL só grava, e só a service role pode executá-la.

**Acessibilidade desde o início.** As opções são `<input type="radio">` e
`checkbox` nativos dentro de `fieldset`/`legend` (`components/ChoiceGroup.tsx`),
estilizados como botões — setas do teclado, leitor de tela e foco funcionam
sem ARIA inventada. Alvos de toque de 44px, a escala de 5 pontos cabe numa
linha a 360px, erros ficam ligados ao campo (`aria-describedby`) e um resumo
recebe o foco ao tentar enviar. Nos gráficos, a cor nunca é a única pista:
a distribuição tem descrição em texto e a tabela de indicadores escreve
todos os números.

## Canal "Avaliar / Denunciar" com fotos

O campo final da avaliação passou a aceitar **denúncia**, não só
comentário, com até 3 fotos. Decisões:

**Denúncia continua dentro da avaliação.** Como pedido, ela é o fim do mesmo
formulário (a refeição avaliada dá contexto de data e horário para quem vai
apurar). `evaluations.comment_kind` distingue `comentario` de `denuncia`, o
painel filtra "Só com denúncia" e o Dashboard conta as denúncias do período.
Denúncia exige descrição de pelo menos 10 caracteres: só a foto não diz o
que aconteceu.

**Não substitui a Ouvidoria — e o formulário diz isso.** O aviso antigo
("não substitui os canais formais de denúncia") ficaria contraditório com o
novo canal. O texto agora explica que a denúncia vai para a equipe que
acompanha o RU (CIAE) e que casos que exigem apuração formal (assédio,
discriminação, irregularidades graves) devem ir para a
[Ouvidoria da UFSC](https://ouvidoria.ufsc.br) (Fala.BR). Continua anônima:
não há como a CIAE responder a quem denunciou. Se a CIAE quiser retorno,
seria preciso um campo opcional de contato — que traz dado pessoal e deve
ser decidido com ela.

**Câmera ou galeria, em qualquer aparelho.** Em todo aparelho dá pra
escolher várias fotos de uma vez (`<input type="file" multiple>`) ou tirar
a foto na hora:

- Com tela de toque (`(any-pointer: coarse)` — celular, tablet, notebook
  touch): dois botões. "Tirar foto" usa `capture="environment"` e abre
  direto a câmera traseira do aparelho, sem pedir permissão de câmera ao
  site; "Escolher da galeria" abre as fotos salvas (várias de uma vez).
- Só com mouse (computador): "Tirar foto" abre a webcam num diálogo nosso
  (`components/CameraCapture.tsx`, via `getUserMedia`), porque o navegador
  de computador ignora o `capture` e abriria o mesmo seletor de arquivos.
  A permissão de câmera só é pedida ao abrir o diálogo e a câmera é desligada
  ao fechar; o quadro capturado passa pelo mesmo preparo das outras fotos
  (redução + sem metadados). Sem webcam ou sem `getUserMedia` o botão nem
  aparece; permissão negada mostra orientação em vez de erro genérico. Além
  disso, "Escolher imagens" + arrastar e soltar.

**Foto reduzida e sem metadados antes de sair do aparelho**
(`frontend/src/lib/images.ts`). Foto de celular tem 5–12 MB; redesenhada num
canvas com no máximo 1600 px e regravada em JPEG fica com ~30–500 KB. Isso
poupa o plano de dados de quem está no RU e, principalmente, **descarta o
EXIF — que inclui a localização GPS e o modelo do aparelho**. Numa denúncia
anônima, esse metadado poderia identificar quem fotografou. Conferido na
prática: uma foto 4000×3000 com GPS e marca de câmera chegou ao bucket com
1600×1200, 32 KB e sem EXIF. O formulário também pede para evitar
fotografar o rosto de pessoas.

**Upload pelo backend, bucket privado.** O frontend continua sem falar com o
Supabase: as imagens vão em base64 no JSON de `POST /evaluations` (limite de
corpo de 9 MB só nessa rota), o backend confere o tipo **pelos bytes do
arquivo** (JPEG/PNG/WebP; um PDF renomeado é recusado) e o tamanho (2 MB), e
sobe para o bucket `evaluation-attachments`, **privado**. O admin vê as
fotos por URL assinada de 1 hora gerada em `GET /evaluations`; o endereço
público do arquivo não funciona (conferido: 400). Se a gravação da
avaliação falhar depois do upload (ex.: avaliação repetida), os arquivos são
apagados — nada de foto órfã.

**Migration sem janela de quebra.** A 009 é aditiva: cria
`submit_evaluation_v2` e mantém a função antiga, para o site em produção
continuar funcionando entre a migration e o deploy. A 010 remove a antiga
depois do deploy.

**Prazo de guarda e download — decidido com a CIAE (10/2026): 90 dias,
com permissão de baixar a foto.** `evaluations.service.ts`
(`cleanupOldAttachments`) remove do Storage e do banco as fotos com mais de
90 dias, contados de `evaluations.created_at` (quando a pessoa respondeu,
não a data da refeição); chamado todo dia por
`.github/workflows/cleanup-attachments.yml` via
`POST /evaluations/attachments/cleanup`, protegido por segredo
compartilhado (`ATTACHMENTS_CLEANUP_SECRET` — não é uma pessoa logada, não
faz sentido pedir token de usuário). Só a foto tem prazo; o texto do
comentário/denúncia e as respostas continuam para sempre, pro histórico de
indicadores (RF09/RF11) não perder dado.

Download: `GET /evaluations` já gerava uma URL assinada pra exibir a
imagem; agora gera uma segunda, com `{ download: true }` (Supabase Storage
seta `Content-Disposition: attachment`), e o histórico mostra um link
"Baixar" ao lado da miniatura. Ainda pendente com a CIAE: se a denúncia
deve ter campo opcional de contato.

## Envio de notificações: central de avisos + Web Push (RF15)

O RF15 começou só com o aviso automático de "novo cardápio publicado". Agora
o admin também **escreve e envia avisos** (Admin → Avisos): "RU fechado no
feriado", "cardápio da semana publicado", "faltou gás, jantar atrasado".
Decisões:

**Dois canais, um garantido e um "toque".** Todo aviso vai para a **central
de avisos** do app (sino no cabeçalho, `GET /notifications` com polling de
60 s) — funciona em qualquer navegador, sem permissão nenhuma. Quem ativar
em "Receber avisos neste aparelho" recebe também uma **notificação push**
(Web Push com chaves VAPID, lib `web-push`), mesmo com o app fechado. Se o
push falhar ou não estiver configurado, o aviso continua no sino: o push
nunca é o único caminho.

**Sem login e sem identidade (RF14).** O público do RU não tem conta, então
o "destinatário" é o aparelho, não a pessoa. `push_subscriptions` guarda só
o endereço do serviço de push do navegador e as chaves públicas de
criptografia que ele gerou; o que cada um já leu fica no `localStorage` do
aparelho. Consequência: não dá para mandar aviso para um grupo específico
(ex.: só bolsistas) — todo aviso é para todos. Segmentar exigiria login do
público, o que mudaria o RF14.

**Push opcional por configuração.** Sem `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` no backend, `GET
/notifications/push/config` devolve `enabled: false`, o botão de ativar some
do app e o admin vê "o aviso aparece só no sino". O par de chaves é gerado
uma vez (`npx web-push generate-vapid-keys`) e **não pode ser trocado** sem
invalidar todas as inscrições feitas.

**Endpoint de inscrição só aceita serviços de push reais.** A inscrição é
aberta (sem login) e, a cada aviso, o backend faz um POST para o endpoint
de cada inscrição. Sem restrição, alguém poderia inscrever uma URL
arbitrária — inclusive interna — e usar o disparo do admin para fazer o
servidor chamá-la (SSRF). `utils/notifications.ts` só aceita HTTPS na porta
padrão em FCM (Chrome/Edge Android/Samsung), Mozilla, Apple e Windows, e as
chaves precisam ter o tamanho exato da especificação. A rota também tem
rate limit (20/hora por IP).

**Disparo síncrono, em lotes.** O envio acontece dentro do `POST
/notifications`, 50 aparelhos em paralelo por vez. Para o volume de um RU
de campus (centenas a poucos milhares de aparelhos) isso termina em
segundos, dentro do limite de 300 s das funções da Vercel, e o admin vê o
resultado na hora ("entregue em 312 aparelhos, 2 com falha"). Inscrições
que o serviço de push responde 404/410 (app desinstalado, permissão
revogada) são apagadas no mesmo disparo. Se um dia passar de dezenas de
milhares, o caminho é uma fila (ex.: Vercel Queues) em vez do loop na
requisição.

**iPhone só com o app instalado.** O Safari no iOS (16.4+) só oferece Web
Push para sites adicionados à Tela de Início. Em vez de um botão que não
faz nada, o painel explica como instalar. A central de avisos funciona
normalmente no Safari.

**Validade e remoção.** O admin pode definir "exibir até" (fim do dia no
horário de Brasília); sem data, o aviso fica no sino por 30 dias. Com data,
vale até ela mesmo depois de 30 dias (até 10/2026 o corte de 30 dias valia
para todos e cortava antes da data escolhida); o "Em vigor" do painel usa o
mesmo critério. Remover
um aviso tira da central, mas **não apaga** a notificação que já chegou nos
aparelhos — o painel avisa isso na confirmação.

**Quem pode enviar avisos — decidido com o projeto (10/2026): qualquer
admin,** sem papel/permissão extra. Já era o comportamento implementado
(`POST /notifications` só exige `requireAuth` + `requireAdmin`, igual a
toda outra ação de admin do sistema) — não precisou de mudança de código,
só deixar de estar em aberto.

**Ainda pendente com a CIAE:** um contato institucional para o
`VAPID_SUBJECT` (e-mail que os serviços de push usam se precisarem falar
com quem envia) — hoje está configurado como a URL do frontend, que
funciona, mas um e-mail de contato real seria mais correto.

## Relatório em PDF pela impressão do navegador, não por biblioteca de PDF

O dashboard tem um botão "Salvar em PDF" (RF10) que chama `window.print()`
com uma folha de estilo `@media print` (`index.css`): some o cabeçalho, a
navegação, as abas, os filtros e o rodapé; entra um título com o período,
o período de comparação e a data de geração; painéis não quebram no meio da
página. No Chrome/Edge/Safari (desktop e celular) "Imprimir" oferece
"Salvar como PDF" sem instalar nada.

**Por quê:** gerar PDF no servidor (Puppeteer) não cabe no tamanho/tempo
de uma função da Vercel do plano gratuito, e gerar no cliente (jsPDF +
html2canvas) vira uma imagem rasterizada do dashboard, pesada e sem texto
selecionável. A impressão do navegador usa o mesmo DOM/SVG do Recharts:
texto de verdade, vetorial, zero dependência. Limitação assumida: a
aparência final depende do navegador (margens, cabeçalho com URL — o
usuário desmarca "Cabeçalhos e rodapés" na caixa de impressão).

## Comparativo com o período anterior (dashboard)

O dashboard busca duas vezes `GET /evaluations/report`: o período filtrado
e o período imediatamente anterior com o mesmo número de dias (01/09 a
30/09 compara com 02/08 a 31/08 — `previousPeriod()` em
`AdminDashboard.tsx`). A variação aparece nos cards (avaliações, média
geral, % de negativas, denúncias) e na tabela de indicadores, com sinal
e cor (verde quando melhora, vermelho quando piora — "menos denúncias" é
melhora). Se a segunda consulta falhar, o dashboard segue sem o
comparativo; não bloqueia nada. Sem endpoint novo: o backend já tinha
tudo, era só uma segunda pergunta.

## Indicadores do dashboard: o que entra e por quê

O dashboard (RF09/RF11) foi desenhado como um painel gerencial, não como
uma lista de contagens: um índice único com meta, o que priorizar, a
tendência, as exceções (refeições críticas, denúncias fora do prazo) e os
recortes. Tudo sai de um único `GET /evaluations/report` (`buildReport` em
`evaluation-rules.ts`, função pura testada sem banco), com os mesmos
filtros de período, refeição e indicador. Nada precisa de identidade
(RF14).

**Consultas em páginas de 1000 (correção de 10/2026).** O PostgREST do
Supabase devolve no máximo 1000 linhas por requisição ("Max rows" do
projeto), mesmo com `.limit(5000)`. Com 1601 avaliações nos últimos 90
dias, o dashboard desse período mostrava 1000 avaliações e índice 73,0 — o
certo era 1601 e 72,1 —, e o histórico e o CSV também paravam em 1000, sem
aviso. `evaluations.service.ts` (`fetchAllPages`) agora busca em páginas de
1000, com a ordem desempatada por `id`, até o teto de 5000 avaliações por
consulta. Se o "Max rows" do projeto for reduzido no painel do Supabase,
`PAGE_SIZE` precisa acompanhar.

**Tela principal x análises detalhadas.** A tela principal mostra só o
que pede decisão, nesta ordem: 4 números (índice com meta, avaliações,
principal problema, denúncias em aberto), **O que precisa de atenção**
(alertas do mais urgente para o menos: denúncias fora do prazo, queda do
índice de 3 pontos ou mais, dimensões a priorizar com o motivo, pior
refeição, prato bem abaixo da meta, amostra pequena — cada um com o
número que o justifica; o de denúncias leva direto para a aba
Denúncias), dimensões contra a meta com o motivo mais citado, tendência
do índice, refeições e pratos. A matriz de prioridades, a distribuição
das respostas, o dia da semana, os motivos por dimensão, o SLA das
denúncias, as avaliações por dia e a participação continuam calculados,
mas ficam em **Ver análises detalhadas**, recolhidas: com tudo aberto ao
mesmo tempo o operador não sabia por onde começar. Os alertas
substituíram o antigo "resumo executivo" em frases.

| Bloco                        | O que responde                                                                                                                          | Como é calculado                                                                                                                                                                                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Índice de satisfação         | Um número de 0 a 100 para a refeição/período, comparado com a meta e com o período anterior                                             | Cada resposta vira um score (Péssimo 0, Ruim 25, Regular 50, Bom 75, Ótimo 100; sim/não: 100 sem problema, 0 com problema). O índice de uma avaliação é a média dos scores que ela respondeu; o índice do período é a média dos índices das avaliações. `index.score` |
| Meta                         | O que a gestão considera aceitável                                                                                                      | `app_settings.meta_satisfacao` (padrão 75 = "Bom"), editável no próprio card via `PUT /questions/settings`. Semáforo: na meta / até 10 pontos abaixo / mais que isso                                                                                                  |
| Resumo executivo             | As 3–5 frases que a CIAE levaria para uma reunião                                                                                       | Gerado no frontend a partir dos números: índice vs meta e vs período anterior, prioridade, pior refeição, denúncias fora do prazo, aviso de amostra pequena (< 30)                                                                                                    |
| Dimensões                    | Score, situação, variação, % satisfeitos (Ótimo + Bom) e % insatisfeitos por pergunta, da pior para a melhor                            | `questions[].score`, `positives`, `negatives`                                                                                                                                                                                                                         |
| Matriz de prioridades        | Onde agir primeiro: o que mais pesa na experiência geral e está abaixo da meta                                                          | Importância = correlação de Pearson entre o score da dimensão e o da experiência geral na mesma avaliação (`questions[].importance`, mínimo 10 pares). Quadrantes pela meta (eixo x) e pela mediana das importâncias (eixo y)                                         |
| Tendência                    | Se está melhorando ou piorando, sem o ruído de dia a dia                                                                                | Por dia até 21 dias; por semana (segunda a domingo, `weekly`) acima disso. Índice + dimensão escolhida, com a linha da meta                                                                                                                                           |
| Refeições críticas           | Quais refeições (data + tipo) puxaram o índice para baixo, com o motivo mais citado e o prato servido                                   | `criticalMeals`: mínimo de 3 avaliações, 5 piores, cruzando `menu_entries` por (data, refeição)                                                                                                                                                                       |
| Por refeição / dia da semana | Se o problema é "o jantar" ou "o domingo" — o RU abre os 7 dias                                                                         | `byMeal`, `byWeekday` com o índice de cada recorte                                                                                                                                                                                                                    |
| Pratos do cardápio           | O que foi servido que foi melhor e pior recebido                                                                                        | `dishes`: score da pergunta "comida" (ou a do filtro), mínimo de 3 respostas, pratos iguais com caixa/espaço diferentes agrupados                                                                                                                                     |
| Motivos                      | O que aconteceu nas respostas negativas: top 5 geral e o detalhe por dimensão                                                           | `questions[].reasons`                                                                                                                                                                                                                                                 |
| Denúncias — SLA              | Recebida / em apuração / resolvida, % resolvidas em até 7 dias, abertas há mais de 7 dias, mais antiga, tempo médio, com foto           | `treatment` (prazo-alvo de 7 dias definido no projeto)                                                                                                                                                                                                                |
| Participação                 | % com comentário/denúncia, fotos, % avaliadas no mesmo dia (calibra a janela retroativa), perguntas por avaliação, pergunta mais pulada | `participation` + `questions[].answered`                                                                                                                                                                                                                              |

**Por que um índice 0–100 e não a média 1–5.** A média 1–5 não é
comparável entre perguntas de escala e de sim/não, e "3,87" não diz se
está bom. Na escala 0–100 todas as dimensões e recortes falam a mesma
língua, a meta é um número que a gestão entende e o semáforo sai direto da
comparação. A média 1–5 continua na API (`average`) e aparece como
detalhe.

**Por que importância por correlação.** Perguntar "o que é mais importante
para você" aumentaria o formulário. A correlação usa o que já é
respondido: se quem avalia mal o tempo de espera também avalia mal a
experiência geral, o tempo de espera pesa. Com menos de 10 pares ou sem
variação a importância fica nula e a matriz avisa em vez de inventar.

**Faixas de cor.** Verde na meta, amarelo até 10 pontos abaixo, vermelho
abaixo disso — as cores de sucesso/destaque/erro do projeto. O número vai
sempre escrito, as tabelas têm descrição em texto e a matriz tem versão em
tabela: nada depende só da cor (RNF Usabilidade).

**"Avaliadas no mesmo dia".** Compara `created_at` (convertido para o fuso
do RU) com `meal_date`. Serve para a CIAE calibrar a janela retroativa
(`janela_retroativa_dias`): se quase ninguém usa a janela, ela pode ser
menor; se muita gente avalia no dia seguinte, não pode.

## Cardápio numa tela só: planejador semanal (`POST /menu/bulk`)

A aba Cardápio tinha dois modos de cadastro — "Uma refeição" (formulário
com todos os campos, mais a lista "Próximos dias") e "Semana inteira" (grade
de 7 dias, sem acompanhamentos, nutrição nem remoção). Quem preenchia
precisava escolher o modo antes de saber qual servia, e para acertar a
nutrição de uma refeição da grade tinha de trocar de tela. Viraram uma só,
`AdminMenuPlanner.tsx` ("Cardápio da semana"):

- **A semana é a unidade, o dia é o que se edita.** Um navegador de dias
  mostra o que já está no ar em cada um (lista com o prato de cada refeição
  no desktop; pílulas com um ponto por refeição no celular) e o dia escolhido
  abre com café, almoço e jantar e todos os campos: prato, guarnição,
  saladas, sobremesa, marcações, itens fixos, acompanhamentos e informação
  nutricional. Acertar uma refeição e montar a semana são o mesmo gesto.
- **Rascunho da semana, salvo em lote.** O que é digitado em qualquer dia
  fica num rascunho; só o que mudou vai para `POST /menu/bulk`, um upsert
  único por (data, refeição): ou grava tudo ou nada. Cada item passa pela
  mesma validação de `POST /menu` (`parseMenuEntry`), com o índice do item
  inválido na mensagem; refeição repetida no lote é 400 (o Postgres
  recusaria o upsert com "cannot affect row a second time"). A barra de
  salvar gruda no pé da tela enquanto há alteração pendente; trocar de
  semana ou fechar a aba com alteração pendente pede confirmação, e visitar
  "Pratos"/"Configurações" não perde o rascunho (o planejador fica montado).
- **A tela abre igual ao que está no ar.** "Jantar igual ao almoço" começa
  ligado só no dia em que isso é verdade no banco (os dois vazios, ou jantar
  idêntico ao almoço). Antes, um almoço sem jantar já abria como "1 refeição
  alterada" sem ninguém ter mexido.
- **Remover é ação explícita** (`DELETE /menu/:id`, com confirmação, no
  cabeçalho da refeição). Apagar o prato principal não remove nem grava: a
  tela avisa e aponta o botão.
- "Copiar semana anterior" preenche só as refeições vazias (o cardápio do RU
  se repete muito) e deixa tudo como rascunho para revisar.

`POST /menu` (uma refeição) continua na API, mas o painel não usa mais.

## Cardápio consultável sem rede (cache da última semana)

O PWA abre sem rede (service worker guarda a casca), mas o cardápio vem
da API. `lib/menuCache.ts` guarda no `localStorage` a última resposta de
cada semana consultada (até 6 semanas, com data/hora). Quando a API não
responde, a tela de Cardápio mostra essa versão com o aviso "Sem conexão
com o servidor. Mostrando o cardápio visto por último em dd/mm às hh:mm".
É só leitura pública — nada sensível fica no aparelho. Não usamos o cache
de runtime do Workbox para `/menu` porque a tela precisa saber (e dizer)
que o dado é antigo; com o cache HTTP transparente ela mostraria um
cardápio velho como se fosse atual.

## Sempre resta um admin, e troca de senha dentro do painel (RF12)

`PATCH /auth/users/:id/role` recusa alterar o próprio papel (400) e recusa
rebaixar o último admin (409): dois admins poderiam rebaixar um ao outro e
ninguém mais entraria no painel — e o papel só muda por essa rota. Conta
com convite ainda não aceito não conta como admin nessa regra (ver
"Segurança em camadas"): ela ainda não entra no painel.

`POST /auth/change-password` (logado) exige a senha atual: a sessão do
painel se renova sozinha por tempo indeterminado (refresh_token), então um
aparelho destravado não pode virar troca de senha sem a pessoa provar que
sabe a senha de hoje. A conferência usa o cliente descartável do login
(`createUserAuthClient()`, nunca o cliente de service role — ver a seção
sobre o vazamento de sessão); a troca usa `auth.admin.updateUserById`, como
na redefinição por e-mail. Passa pelo `authLimiter` (10 tentativas / 15
min) porque confere senha, igual ao login.

**A redefinição por e-mail só aceita o token do link (correção de
10/2026).** `POST /auth/reset-password` aceitava qualquer access_token
válido — inclusive o da sessão do painel, guardado no navegador —, o que
derrubava a proteção acima: com o aparelho destravado, dava para trocar a
senha sem a senha atual. O link do e-mail abre uma sessão cujo claim `amr`
do Supabase Auth é `otp`; a do painel é `password` (e continua `password`
depois de cada refresh). A rota agora recusa sessão `password` com o mesmo
"link inválido ou expirado" (`sessionAuthMethods` em `auth.service.ts`).
Quando o link vence ou já foi usado (alguns serviços de e-mail abrem o link
para checar segurança, o que conta como uso), o Supabase volta para o app
com `#error_code=otp_expired`; o app mostra "Link expirado" e leva ao login
em vez de cair no cardápio sem explicação.

## Diálogos de confirmação próprios em vez de `confirm()`

Remover cardápio/aviso e enviar aviso para todos confirmavam com o
`confirm()` nativo: funciona, mas é um pop-up genérico do sistema, sem a
identidade visual, sem detalhe do que vai acontecer e, no celular, fácil
de confirmar sem ler. `components/Dialog.tsx` é um modal próprio
(role="dialog", aria-modal, foco preso dentro, Esc fecha, página atrás não
rola, foco volta a quem abriu). Overlay simples em vez de
`<dialog>.showModal()`: mesmo comportamento em todo navegador e no jsdom
dos testes. O mesmo componente serve para a troca de senha.

## Resposta à denúncia: situação e anotação na própria avaliação (RF08)

Até aqui o ciclo da denúncia parava em "o admin viu". Agora cada denúncia
tem uma situação (`recebida` → `em_apuracao` → `resolvida`), uma anotação
do que foi feito (até 1000 caracteres) e quem/quando registrou
(`PATCH /evaluations/:id/treatment`, só admin). Aparece no Histórico (com
filtro "Situação da denúncia"), no card de Denúncias do dashboard ("N em
aberto") e no CSV (`situacao_denuncia`, `tratamento_denuncia`,
`tratada_por`, `tratada_em`).

**Colunas na própria `evaluations`, não uma tabela de histórico de
tratamento.** Uma denúncia de RU tem um dono (a CIAE) e uma resposta; a
gestão quer saber "em que pé está e o que foi feito", não uma trilha de
auditoria por mudança de estado. Um registro por denúncia é o que a tela
mostra e o que o CSV exporta. Se um dia precisar de trilha, a migration é
aditiva.

**Quem denunciou continua anônimo (RF14).** `treatment_updated_by_id`
aponta para o admin que tratou, nunca para quem avaliou — a avaliação não
tem identidade para apontar.

**Denúncia nasce "recebida" por gatilho** (`sql/014`), então a RPC
`submit_evaluation_v2` não mudou e denúncias anteriores à migration foram
preenchidas pelo `update` da própria migration. O backend ainda trata
`treatment_status = null` em denúncia como "recebida" (inclusive no filtro),
para o caso de a migration rodar depois do deploy.

**Aba "Denúncias" separada do Histórico (`AdminReports`).** O Histórico
mistura avaliações, elogios/sugestões e denúncias — serve ao RF16, mas quem
precisa _agir_ sobre uma denúncia não quer filtrar toda vez. A aba mostra só
`comment_kind = 'denuncia'`, abre em "Em aberto" (recebida + em apuração),
usa período padrão de 90 dias (denúncia fica pendente por mais tempo que os
30 dias do painel) e baixa todas as denúncias do período de uma vez,
filtrando a situação no cliente — assim os contadores por situação saem da
mesma resposta e trocar de filtro não vai ao servidor. O tratamento
(`TreatmentPanel`) e as imagens (`EvaluationAttachments`) são os mesmos
componentes do Histórico, extraídos para arquivos próprios. A distinção
comentário/denúncia continua sendo escolha de quem avalia, no fim do
formulário (`FinalNote`); o admin não reclassifica — mudar isso exigiria
auditoria e foge do RF08.

## Gestão de denúncias no estilo CRM: protocolo, responsável, prazo e linha do tempo (RF08, RF10, RF16)

A aba Denúncias era uma lista de cards com situação + uma anotação. Com mais
de um admin tratando, faltava responder "de quem é essa?", "qual está
atrasada?" e "o que já foi feito, por quem?". A aba virou um painel de
chamados (`sql/019_report_management.sql`):

- **Protocolo** (`report_number`, exibido como `DEN-0042`): sequência
  própria, atribuída pelo mesmo gatilho que já fazia a denúncia nascer
  "recebida" — a RPC de envio não muda. É o que a CIAE cita ao conversar
  sobre um caso, e a busca acha por "42" ou "DEN-0042".
- **Prioridade** (baixa/média/alta/urgente, padrão média), **categoria**
  (higiene, corpo estranho, qualidade, quantidade, atendimento, estrutura,
  outro — lista fixa no `check`, porque alimenta indicadores; mudar a lista
  é uma migration) e **responsável** (`report_assignee_id`, só admin — a RPC
  recusa outro papel).
- **Prazo**: o mesmo SLA de 7 dias do Dashboard (`REPORT_SLA_DAYS`), contado
  de quando a denúncia chegou. No card: "N dias de prazo", "Vence em N dias"
  (≤ 2) ou "Atrasada há N dias"; resolvida: dentro ou fora do prazo.
- **Linha do tempo** (`report_events`): um evento por mudança de situação,
  prioridade, categoria ou responsável, e por anotação, com quem e quando.
  Isto **substitui a decisão anterior** de não ter trilha ("a gestão quer
  saber em que pé está, não uma auditoria"): com vários admins e anotações
  sobrescritas, a pergunta "o que foi feito" deixou de ter resposta. As
  colunas `treatment_*` da 014 continuam como estado atual (o
  `treatment_note` fica com a última anotação, para o CSV e o Histórico).
- **Marcos de tempo** `report_first_action_at` e `report_resolved_at`. O
  Dashboard calculava o tempo de resolução por `treatment_updated_at`, que
  passou a mudar quando alguém anota algo depois de resolver; agora usa
  `report_resolved_at` (com fallback para o antigo).

**Uma RPC (`update_report`) em vez de vários `update`/`insert` do backend.**
Mudar a situação e registrar o evento precisam acontecer juntos; a função
trava a linha (`for update`), compara cada campo, grava só o que mudou e
devolve nada quando nada mudou (salvar duas vezes não duplica eventos).
`PATCH /evaluations/:id/treatment` passou a aceitar mudanças parciais
(`status`, `priority`, `category`, `assigneeId`, `note` — ausente = não
mexer, `null` = limpar); o formato antigo (`status` + `note`) continua
válido, então o painel do Histórico não precisou mudar de contrato.
`execute` só para `service_role`.

**Tela.** Indicadores do período (em aberto, atrasadas, alta/urgente, sem
responsável, resolvidas no prazo, tempo médio de resolução e de 1ª ação),
idade das abertas e distribuição por categoria; os KPIs "Atrasadas" e "Sem
responsável" e as categorias funcionam como filtro. O funil aparece em
**quadro** (kanban, arrastar entre colunas muda a situação; botão de próximo
passo no card para teclado e celular) ou **lista** (tabela na ordem de
trabalho: abertas, mais graves, mais antigas). A **ficha** (gaveta lateral,
tela cheia no celular) reúne gestão, relato com fotos e a linha do tempo,
com "Assumir e iniciar apuração" em um clique. **Resolver exige anotação**
do que foi feito (na tela, não no banco: reabrir e resolver de novo a mesma
denúncia sem repetir texto continua possível pela API). As regras (SLA,
filtros, ordenação, indicadores) ficam em `frontend/src/lib/reports.ts`,
funções puras testadas à parte.

**Ficha guiada por etapa (nov/2026).** A ficha anterior abria com dois
formulários (gestão e resposta pública), cada um com o seu "Salvar", e só
depois mostrava o relato; a situação podia mudar por três caminhos (controle
segmentado, "Assumir" e o quadro). Ela passou a seguir a ordem do trabalho:
**relato primeiro** (texto, fotos, respostas), depois um único bloco
**"Próximo passo"** conforme a etapa — triagem ("Assumir e iniciar
apuração"; se já há responsável, só "Iniciar apuração"), apuração ("Concluir
denúncia") e concluída ("Reabrir") —, a classificação, a resposta pública e
as anotações junto do histórico. Decisões:

- **Sem "Salvar alterações".** Prioridade, categoria e responsável gravam ao
  escolher (cada mudança já era um evento na linha do tempo, então é
  reversível e auditável); a anotação tem o próprio botão. As gravações vão
  em fila, uma por vez, e se uma falha o seletor volta ao valor que vale.
- **Concluir é um passo só:** o que foi feito (interno, obrigatório) e a
  resposta para quem denunciou (pública, opcional) com a opção do mural, que
  antes exigia resolver, salvar e voltar ao outro formulário. Marcar o mural
  abre ali mesmo o campo "O que foi relatado" (resumo público, obrigatório
  para publicar — ver sql/033), e sem ele a conclusão nem começa. São duas
  chamadas (`/treatment` e depois `/public-response`); se a segunda falha, a
  denúncia fica resolvida e o texto digitado reaparece no editor de resposta
  pública para tentar de novo.
- **Rótulos de quem vê o quê:** "Visível para quem denunciou" na resposta
  pública e "Só a equipe vê" nas anotações, para ninguém escrever detalhe
  interno no campo público.
- **Filtros:** a busca e os atalhos "Minhas" / "Sem responsável" (com a
  contagem das abertas) ficam sempre à vista; período, prioridade, categoria,
  responsável e refeição ficam em "Mais filtros", que mostra quantos estão
  valendo quando recolhido.

**Continua anônimo (RF14).** Eventos, responsável e "quem tratou" apontam só
para admins; a denúncia segue sem identidade de quem a enviou.

## Cardápio no formato do quadro do RU (fixo, carne, guarnição, saladas, lácteos/glúten)

O cardápio que o RU divulga hoje (imagem do restaurante terceirizado) tem,
por dia: um bloco **fixo** (arroz branco, arroz integral, feijão, proteína
vegetal), a **carne** (prato principal), a **guarnição** e **saladas** ("2
opções"), com "contém lácteos: sim/não" e "contém glúten: sim/não" na carne e
na guarnição, e "com/sem adição intencional de origem animal" na guarnição;
no topo, "cardápio sujeito a alteração" e a nutricionista responsável (CRN).

**Modelo (sql/015, aditiva):** `menu_entries.garnish`, `salads` e
`item_flags` (jsonb `{ main_dish: { lactose, gluten }, garnish: { lactose,
gluten, animal_origin } }`), validado chave a chave no backend
(`isValidMenuItemFlags` — meio declarado não serve, o quadro mostra sim ou
não). `sides` continua como "outros acompanhamentos". Itens fixos,
nutricionista e aviso são três chaves em `app_settings`
(`GET /menu/settings` público, `PUT` só admin), não colunas por refeição:
mudam uma vez por semestre, não por dia.

**Decisões:** proteína vegetal entrou como item fixo (é todo dia, como no
quadro); saladas é texto livre ("2 opções" ou a lista); as marcações são
sempre declaradas nas refeições salvas pelo painel (padrão "não"), igual ao
quadro, e refeições anteriores à migration (sem `item_flags`) simplesmente
não mostram os selos. Calorias e macros continuam opcionais — o RU não os
divulga hoje, mas o campo já existia e não custa manter.

**Itens fixos ajustáveis por refeição (sql/016).** A lista em `app_settings`
continua sendo o padrão, mas o quadro real tem exceções: feijão preto numa
quarta, sem arroz integral num feriado, e o café da manhã não tem arroz e
feijão. Em vez de obrigar o admin a mexer na configuração global (e lembrar
de voltar), `menu_entries.fixed_items` (jsonb, lista de textos) guarda a lista
só daquela refeição: `null` = usa o padrão; lista (mesmo vazia) = substitui o
padrão nessa refeição. O Cardápio público resolve
`entry.fixed_items ?? settings.fixedItems`, e o painel ("Cardápio da
semana") tem um botão "Ajustar itens fixos" que abre o campo já
preenchido com a lista padrão, com "Voltar ao padrão" para gravar `null` de
novo. Mesmos limites da lista padrão (20 itens de até 60 caracteres),
validados em `normalizeFixedItems`. Alternativa descartada: uma lista padrão
por refeição do dia (`cafe`/`almoco`/`jantar`) em `app_settings` — resolveria
o café da manhã, mas não as exceções pontuais, que foram o pedido.

## Redesign v2: dia ou semana no cardápio, passos na avaliação, tokens no CSS

Depois das telas ficarem funcionalmente completas, a apresentação foi
refeita de ponta a ponta (`frontend/src/index.css` reescrito; mesmas classes
mantidas onde os testes e a auditoria mobile já dependiam delas). O que
mudou de desenho, e por quê:

- **Cardápio em duas visões.** "Dia" mostra as três refeições no formato do
  quadro do RU (cabeçalho tingido pela cor da refeição, prato principal em
  destaque, blocos com rótulo). "Semana" mostra os 7 dias × 3 refeições
  numa grade só com prato principal, guarnição e sobremesa — é a forma mais
  rápida de ver a semana inteira de uma vez; tocar numa célula volta para
  o dia. O seletor de dia ganhou três pontinhos (uma por refeição já
  divulgada), um botão "Hoje" e o intervalo por extenso ("12 a 18 de out").
  A página passou a usar o contêiner largo para os três cartões caberem lado
  a lado no desktop.
- **Avaliação em três passos numerados** (refeição, "Como foi?",
  comentário/denúncia), com um indicador "N de M respondidas" no passo 2 e
  um lembrete de anonimato junto do botão de envio. A pergunta "Qual
  refeição você quer avaliar?" virou o título do passo 1; a legenda do
  `fieldset` continua no DOM, só visualmente escondida, para o leitor de
  tela e para o teste que busca o grupo pelo nome.
- **Painel admin**: cabeçalho com quem está logado, abas com ícone sobre o
  rótulo e rolagem horizontal no celular (em vez de quebrar em duas linhas),
  KPIs com rótulo em caixa alta e cor de tom (bom/atenção/ruim) na borda
  superior, histórico com cabeçalho por avaliação e lista de cardápios
  agrupada por dia.
- **Tokens no `:root`** para tipografia (`--text-xs`…`--text-3xl`), alturas
  de controle (`--control-h`), cores derivadas (`--color-ink-soft`,
  `--color-coffee-soft`) e utilitários (`.eyebrow`, `.section-head`,
  `.field__hint`, `.badge--solid`, `.btn-icon`, `.btn-secondary`), para
  tirar os `style={{ fontSize }}` espalhados pelas telas.
- Continua sem sombras suaves e sem cantos muito arredondados (visao-geral.md):
  a hierarquia vem de faixas tingidas, bordas finas e tipografia.

Verificação: testes do frontend (155) passando, `tsc` limpo, e screenshots
em 390/768/1366 px (puppeteer-core, fora do repositório) sem overflow
horizontal nem erro de console.

## Recarga do cartão: passagem para o app.ufsc.br, não iframe

A recarga de créditos do cartão do RU é do sistema oficial da UFSC
(app.ufsc.br, opção "PIX e Saldo", pagamento por PIX ou cartão de crédito
com compensação automática — conforme [ara.ufsc.br/ru](https://ara.ufsc.br/ru/)).
A aba "Recarga" do RU Sistema não reimplementa nada disso: ela explica os
passos e abre o login da Autenticação Centralizada já apontando para o app
(`https://sistemas.ufsc.br/login?service=https://app.ufsc.br/auth`).

- **Por que não embutir num iframe** para parecer que a pessoa não saiu do
  app: `sistemas.ufsc.br` responde `X-Frame-Options: DENY` (conferido com
  `curl -I`), então o navegador recusa mostrar o login dentro de outra
  página. E mesmo que deixasse, pedir a senha da UFSC dentro de um site que
  não é da UFSC é exatamente o padrão de phishing que a gente deveria evitar
  ensinar — com a identidade visual próxima da oficial, mais ainda. Proxy
  reverso do login está fora de cogitação pelo mesmo motivo (passaria a
  senha pelo nosso backend).
- **Como fica "integrado" mesmo assim**: o botão é um link com
  `target="_blank" rel="noopener noreferrer"`. No PWA instalado, link
  externo abre o navegador por cima do app (Custom Tab no Android,
  visualizador do Safari no iOS), que fecha de volta no RU Sistema. A tela
  guarda em `sessionStorage` quando a recarga foi aberta e, ao voltar a ficar
  visível (`visibilitychange`) em até 1 hora, mostra "De volta ao RU
  Sistema" com o lembrete de que o crédito entra sozinho e um atalho para o
  cardápio. Sem rede, o botão fica desabilitado com aviso.
- O "RU Sistema → app.ufsc.br" no topo do cartão deixa explícito para onde o
  botão leva, e o texto diz que o login acontece em `sistemas.ufsc.br` e que
  o RU Sistema não vê senha nem dados de pagamento.
- Não entramos em valores de passe nem limites de recarga: variam por
  categoria e campus e mudam com o tempo — o próprio app.ufsc.br mostra.

## Segurança em camadas (revisão de 10/2026 — RF12, RNF Segurança)

Pedido da dupla: "deixar o sistema 100% seguro". Segurança absoluta não
existe; o que dá para fazer é fechar os buracos concretos e somar camadas
independentes, para que o erro numa delas não vire vazamento. Ficaram de
fora, por decisão da dupla: verificação em duas etapas (MFA) e mudança na
política de senha (continua o mínimo de 8 caracteres).

**1. Banco fechado para a chave anônima (`sql/021`).** O frontend nunca fala
com o Supabase, mas a chave anônima existe e não é segredo por definição. O
Supabase dá a `anon`/`authenticated` todos os privilégios em toda tabela,
sequência e função do schema `public`, inclusive nas criadas depois — o RLS
era a única barreira, e uma policy errada bastava (foi o caso da `020`). A
`021` revoga esses privilégios, também os padrão para objetos futuros: só a
`service_role` (o backend) acessa o banco. Tabela nova sem RLS ou policy
mal escrita deixam de ser exploráveis pela API de dados do Supabase. O RLS
continua ligado, como mais uma camada.

**2. Contas só por convite.** Até aqui qualquer pessoa criava conta em
"Criar conta". A conta nascia sem acesso (papel `usuario`), mas existia —
login, sessão, um alvo a mais —, e o e-mail nunca era comprovado. Agora:

- Não há cadastro público (`POST /auth/signup` saiu). Um admin convida na
  aba Usuários (`POST /auth/users/invite`: nome, e-mail e papel), o Supabase
  manda o link e a pessoa define a senha na tela "Criar sua senha" — mesmo
  caminho da redefinição (`#access_token=...&type=invite` →
  `POST /auth/reset-password`).
- Convite pendente pode ser reenviado (é só convidar de novo) ou cancelado
  (`DELETE /auth/users/:id/invite`, que apaga a conta pendente e invalida o
  link). Conta já ativa não sai por aí: para tirar o acesso, rebaixa-se.
- O convite é só para quem usa o painel: papel `admin` ou `nutricionista`
  (11/2026). Aluno avalia sem conta (RF14), então convidar alguém como
  `usuario` só criava uma conta sem uso; o backend recusa com 400 e a tela
  nem oferece a opção. `usuario` continua existindo na troca de papel, para
  tirar o acesso ao painel de uma conta ativa sem apagá-la.
- Convite pendente não conta como admin na regra "sempre resta um admin":
  senão dava para rebaixar o último admin ativo contando com alguém que
  nunca entrou.
- Se o link for "usado" por um verificador de e-mail (Outlook e afins abrem
  links para checar segurança), a conta fica ativa sem senha. "Esqueci
  minha senha" resolve — manda um link novo e serve também para conta de
  convite —, e as mensagens de "Link expirado" e de "já existe uma conta"
  dizem isso.
- **Convite para fora da equipe exige SMTP próprio no Supabase**: o SMTP
  padrão só entrega para membros da organização no painel do Supabase
  (conferido na documentação, 10/2026). Sem ele, o convite responde 503
  explicando o que configurar — ver
  [checklist-deploy.md](checklist-deploy.md), seção 11.
- No painel do Supabase também é preciso desligar "Allow new users to sign
  up": sem a rota no backend o app já não cadastra ninguém, mas a API do
  Supabase Auth aceitaria cadastro direto com a chave anônima. O convite
  pela API administrativa continua funcionando com o cadastro desligado.

**3. Sessões que terminam de verdade.**

- "Sair" encerra a sessão no servidor (`POST /auth/logout` →
  `auth.admin.signOut(token, 'local')`). Antes só apagava os tokens do
  navegador: o refresh_token continuava valendo — inclusive se alguém o
  tivesse copiado.
- Trocar a senha encerra as outras sessões da conta (`'others'`);
  redefinir pelo e-mail encerra todas (`'global'`), porque é o caminho de
  quem perdeu o controle da conta.
- **8 horas sem uso** (sem clique nem tecla) encerram a sessão do painel,
  também no servidor (`frontend/src/lib/idle.ts`). A última atividade fica
  no localStorage, então vale para todas as abas; quem volta no dia
  seguinte cai direto no login. Por quê 8 horas: um dia de trabalho — o
  computador compartilhado da CIAE não fica com o painel aberto para
  sempre (o refresh_token renovaria a sessão indefinidamente).
- Limitação conhecida: os tokens ficam no localStorage, legíveis por um
  eventual XSS. A CSP abaixo é a mitigação. Cookie `httpOnly` exigiria
  frontend e API no mesmo domínio (hoje são dois `*.vercel.app`), mudança
  maior que o ganho neste escopo.

**4. Cabeçalhos de segurança.**

- API (`backend/src/middleware/securityHeaders.ts`): `Cache-Control:
no-store` (resposta com dado de avaliação ou de conta não fica em cache de
  navegador nem de proxy), `X-Content-Type-Options: nosniff`, CSP
  `default-src 'none'; frame-ancestors 'none'` (a API só devolve JSON),
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` e sem
  `X-Powered-By`.
- Frontend (`frontend/vercel.json`): CSP sem `unsafe-inline` nem
  `unsafe-eval` — script só do próprio site; estilo do próprio site e do
  Google Fonts; imagem do próprio site, `data:`/`blob:` (prévia das fotos)
  e do Storage do Supabase (fotos das denúncias, por URL assinada); conexão
  só com o próprio site e a API; `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'`, `frame-ancestors 'none'` + `X-Frame-Options: DENY`
  (contra clickjacking) e `upgrade-insecure-requests`. Mais `nosniff`,
  `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`
  e `Permissions-Policy` liberando só a câmera (foto da denúncia).
- Conferido num navegador de verdade (Chrome headless com puppeteer-core,
  fora do repositório): o build servido com esses cabeçalhos, percorrendo
  cardápio, avaliação com foto, login e "Sair", link de convite e todas as
  abas do painel — **zero violações de CSP**, service worker ativo e fontes
  carregando. O Recharts aplica estilo via CSSOM (não por atributo
  `style`), por isso funciona sem `unsafe-inline`.
- **Trocou a URL da API ou o projeto do Supabase? Atualize `connect-src` e
  `img-src` em `frontend/vercel.json`** — senão o navegador bloqueia as
  chamadas e as fotos.

**5. Registro das ações de admin (`admin_audit_log`, `sql/021`).** Convite
enviado, convite cancelado e mudança de papel ficam registrados com quem
fez, em quem e quando (`backend/src/services/audit.service.ts`). O registro
é "melhor esforço": se a gravação falhar, a ação acontece e o erro vai para
o log. Desde a 023 a tabela recebe toda ação do painel e tem tela — ver
"Super admin e log do painel" abaixo.

**6. Dependências.**

- `npm audit` zerado. Na `main` havia 12 alertas, 2 deles em dependências
  que vão para produção: `proxy-addr` (crítico — falsificação de IP quando o
  `trust proxy` confia numa lista de sub-redes; aqui ele confia por número
  de saltos, `1`, então o risco prático era baixo) e `ip-address`
  (moderado, usado pelo limite de taxa). Resolvidos com `npm audit fix`,
  sem mudança de versão major.
- `ts-node-dev` trocado por `tsx` (`npm run dev` no backend): ele puxava um
  `chokidar` antigo com alerta alto sem correção.
- `@supabase/supabase-js` saiu do frontend: não era usado (o frontend nunca
  fala com o Supabase) e só aumentava a superfície.
- `allowScripts` no `package.json` (npm 11): o único pacote com script de
  instalação, o esbuild, ficou negado — o binário já vem pelas dependências
  opcionais. Script de instalação novo em dependência aparece em
  `npm install-scripts ls` para revisão.
- O CI roda `npm audit --omit=dev --audit-level=high`: dependência de
  produção com alerta alto ou crítico deixa o CI vermelho.

**7. GitHub Actions.** Cada workflow declara `permissions` mínimas
(`contents: read`, ou nenhuma para os que só chamam a API). O backup deixou
de levar sessões e tokens do Supabase Auth e é criptografado quando o secret
`BACKUP_PASSPHRASE` existe — ver "Backup do banco via GitHub Actions" acima.

**O que só a equipe faz (painel do Supabase e do GitHub):** ver
[checklist-deploy.md](checklist-deploy.md), seção 11.

## Overrides de `minimatch` e `glob` na raiz (RNF Segurança, 11/2026)

Ao ligar o Dependabot (06/11/2026) apareceram 25 alertas, todos em
dependências de **desenvolvimento** (nada que roda no servidor — o CI já
barrava as de produção). `npm audit fix` resolveu os três altos (undici, vite,
zod) e os moderados de Vitest/fast-uri. Sobraram dois que o npm só sabia
"corrigir" com **downgrade** de major (ESLint 10 → 9, vite-plugin-pwa 1.3 →
1.1), o que não faz sentido:

- **minimatch** (ReDoS, vulnerável `< 11.0.1`): o ESLint 10, o
  `@eslint/config-array` e o `typescript-eslint` ainda pedem `^10`;
- **glob** (vulnerável `<= 14.0.1`): o `workbox-build` (gera o service worker
  do PWA) ainda pede `^11`.

A correção foi declarar `minimatch@^11.0.5` e `glob@^14.0.4` como
devDependencies da raiz e apontar os `overrides` do `package.json` para elas
(`"$minimatch"`, `"$glob"`), só nesses pacotes — o resto da árvore que usa
versões antigas e não vulneráveis (ex.: `minimatch@5` do `filelist`) não é
tocado. Lint, testes e o build do PWA conferem que a API das versões novas
continua servindo. **Quando** ESLint, typescript-eslint e workbox-build
passarem a pedir versões corrigidas, apagar as duas devDependencies e o bloco
`overrides` (`npm ls minimatch glob` mostra quem pede o quê).

Sem correção: `deepmerge <= 4.3.1` (severidade baixa, usado pelo plugin de
resolução do Rollup dentro do workbox-build) não tem versão corrigida
publicada. Roda só no build, sobre a nossa própria config — sem entrada de
usuário — então o alerta foi aceito e dispensado no GitHub com esse motivo.

## Super admin e log do painel (RF12, RNF Segurança)

**O que é.** A aba **Logs** do painel mostra tudo o que foi feito nele —
cardápio, perguntas e motivos, tipos de resposta, avisos, tratamento de
denúncias, usuários (convites, papéis, abas) e exportações de CSV — com
quem fez, quando, o alvo e o que foi enviado. Só o **super admin** vê.

**Super admin = admin com uma marcação, não um quarto papel.** A coluna
`profiles.is_super_admin` (`sql/023`) só muda por SQL; não existe rota para
ela. Assim:

- nenhum admin consegue se promover a super admin nem tirar a marcação de
  outro pela tela Usuários (o mesmo raciocínio de a aba Usuários nunca ser
  liberável para a nutricionista);
- todo o resto do sistema continua checando `role = 'admin'` sem mudança —
  um papel novo obrigaria a revisar cada `requireAdmin` e cada RPC;
- o check `profiles_super_admin_is_admin_check` garante no banco que super
  admin é sempre admin: rebaixar a conta pela tela Usuários esbarra nele e o
  backend responde 409. O middleware também confere `role === 'admin'`
  antes de ler a marcação.

Quem é auditado (o admin comum) não lê nem filtra a própria trilha. Para
marcar alguém, no SQL Editor:

```sql
update public.profiles set is_super_admin = true
where id = (select id from auth.users where email = '<e-mail>');
```

**Como grava: middleware na rota, não chamada em cada controller.** Cada
rota de escrita do painel declara `audit('<ação>')` depois de
`requirePermission` (`backend/src/middleware/audit.ts`). O middleware só
grava quando a resposta dá certo (status < 400), com o id da URL (ou o id
criado, que volta na resposta) como alvo e o body/query como detalhes —
campos com cara de senha ou token saem como `[omitido]`. Ações de usuários
continuam gravadas pelo `auth.service.ts`, com detalhes próprios.

- **Por que antes de a resposta sair.** O middleware segura o `res.end` até
  o insert terminar. Na Vercel a função pode ser congelada assim que a
  resposta é enviada, e um insert disparado "depois" se perderia sem erro.
  Custa um insert a mais (~dezenas de ms) por escrita do painel, nunca nas
  rotas públicas.
- **Por que não esquece rota nova.** `backend/src/routes/audit.test.ts`
  percorre os routers e falha se aparecer rota de escrita sem `audit()` que
  não esteja na lista de exceções (com o motivo de cada uma). Os testes de
  autorização conferem que cada escrita do painel grava de verdade em
  `admin_audit_log`.

**O que fica de fora, de propósito.**

- Avaliações e inscrições de push: são anônimas (RF14). Gravar quem
  avaliou, ou IP e horário de cada envio, permitiria cruzar com
  `evaluations.created_at` e identificar a pessoa.
- Login, logout e troca de senha: foi escolha do escopo desta entrega (só
  ações no painel). O log de auditoria do Supabase Auth não grava mais em
  `auth.audit_log_entries` neste projeto (a tabela está vazia), então hoje
  essas ações não ficam registradas em lugar nenhum consultável pelo
  backend — se precisar, é um `recordAudit` em `auth.service.ts`.
- Leituras comuns (listas, dashboard). A exportação de CSV entra porque
  tira dados do sistema.

**Nome de quem fez.** O log mostra o nome atual da conta (join com
`profiles`) e, se a conta tiver sido apagada, o `actor_name` gravado na
hora pelo middleware.

## Dashboard agregado no banco, e aviso quando a lista é cortada (RF09–RF11, RF13)

**O problema.** O relatório baixava todas as avaliações do período (com
respostas e motivos aninhados), em páginas de 1000, até um teto de 5000, e
calculava tudo no Node. Acima de 5000 o dashboard e o CSV saíam calculados
sobre parte do período, sem aviso — o mesmo tipo de bug do limite de 1000
linhas do PostgREST, só que mais adiante. Num RU cheio, um relatório de
semestre passaria do teto.

**Dashboard: agrega no Postgres.** A RPC `evaluation_report_facts`
(`sql/024`) devolve só somas e contagens por grupo (refeição, pergunta,
opção, motivo, dia); a divisão, o arredondamento e o formato final
continuam no backend (`finalizeReport` em `evaluation-rules.ts`). A
resposta de `GET /evaluations/report` não mudou, então o frontend do
dashboard ficou igual. Sem teto: o banco soma quantas avaliações houver.

**Por que as somas no SQL e o resto no JS.** Dá para validar uma contra a
outra. `factsFromRows` calcula em JS as mesmas somas a partir das linhas —
é a referência executável da RPC, e os testes de regra do relatório passam
por ela (`buildReport = finalizeReport(factsFromRows(...))`). Antes de
subir, a RPC foi conferida contra o JS nos dados de produção (1.602
avaliações, 7 combinações de filtro, cada número com tolerância de 0,0001):
iguais em tudo. A conferência ficou no repositório:

```
npm run compare-report -w backend -- 2026-08-01 2026-11-30
```

Mudou uma métrica? Mudar os dois lados e rodar o comando num banco.

Uma diferença deliberada em relação à versão antiga: quando dois motivos
empatam como "mais citado" numa refeição crítica, ganha o de rótulo menor
em ordem alfabética (antes ganhava o que aparecia primeiro nas linhas, uma
ordem que dependia da consulta).

**Histórico, Denúncias e CSV: avisam.** Esses precisam das linhas, então
continuam com o teto de 5000 — mas agora a API diz quando cortou:
`GET /evaluations` devolve `{ items, truncated }` e o CSV vem com o
cabeçalho `X-Truncated: true` (exposto no CORS). O painel mostra o aviso
"encurte o período" em vez de exibir uma parte como se fosse tudo. Para
saber se cortou, a consulta pede uma linha além do teto.

`questionId` e `reasonId` nos filtros agora precisam ser uuid (400 se não
forem): vão para a RPC, numa coluna uuid.

## Cartaz com QR code para as mesas (RF05)

A avaliação dependia de a pessoa lembrar de abrir o app; o push quase não
é usado (1 aparelho inscrito em 01/11/2026). O cartaz põe a avaliação na
mesa: quem lê o QR cai no Avaliar com a refeição já marcada e avalia
enquanto ainda lembra da comida.

- **O QR não leva data.** Um cartaz impresso fica semanas na mesa e serve
  ao café, ao almoço e ao jantar. O link é `/?aba=avaliar&refeicao=agora`
  (a refeição provável pela hora em que é lido) ou `refeicao=cafe|almoco|jantar`
  para um cartaz de fila ou balcão — aí vale a vez mais recente em que essa
  refeição foi servida (`mealFromLink`, `lib/evaluation.ts`). Fora da janela
  retroativa não marca nada e a pessoa escolhe como sempre; a escolha
  continua editável.
- **Gerado no navegador, sem serviço externo.** `qrcode-generator` (MIT,
  sem dependências) monta a matriz e `components/QrCode.tsx` desenha em
  SVG — nítido em qualquer tamanho de impressão, preto no branco e com a
  margem de 4 módulos que os leitores precisam; correção de erro M (~15%,
  aguenta cartaz sujo ou amassado). Conferido antes de subir: os 4 links
  rasterizados no Chrome e lidos por um decodificador independente (jsQR),
  inclusive a 180 px.
- **Imprime só o cartaz.** "Imprimir cartaz" põe `printing-poster` no
  `body` e o CSS de impressão esconde o resto da página; o cartaz leva o
  aviso de protótipo acadêmico, como o rodapé do app.
- **Não grava de onde veio a avaliação.** Saber quantas vieram pelo QR
  pediria uma coluna nova em `evaluations` e mudar a RPC de envio; fica
  para quando a CIAE quiser medir o efeito dos cartazes.

## Quem denunciou acompanha a denúncia, sem se identificar (RF08, RF14, RF16)

O quadro de denúncias do painel tinha situação, prazo e linha do tempo, mas
quem denunciou nunca sabia o que tinha acontecido — e sem retorno a pessoa
não denuncia de novo.

**Código de acompanhamento.** Ao enviar uma denúncia, `POST /evaluations`
devolve um código aleatório (`XXXX-XXXX-XXXX`, 12 símbolos do alfabeto de
Crockford = 60 bits; sem I, L, O, U, então ninguém confunde 0 com O ao
copiar). Ele aparece uma única vez na tela de sucesso e fica guardado só no
aparelho (`localStorage`, `lib/trackingCodes.ts`), com opção de remover.

- **No banco, só o HMAC** (`report_tracking_hash`, mesmo segredo da
  deduplicação — `utils/dedupe.ts`). Quem tem o banco não chega ao código,
  e o código não diz nada sobre quem denunciou: o anonimato do RF14
  continua.
- **O protocolo DEN-0042 não serve para isso**: é sequencial, qualquer um
  adivinharia o dos outros.
- **Consulta pública** em `GET /evaluations/track/:code`, com limite de 30
  consultas a cada 15 minutos por IP (`trackLimiter`). Com 60 bits,
  adivinhar o código de outra pessoa não é viável. Código mal formado
  responde 404, igual a inexistente, sem pista de qual é o caso. A entrada
  aceita minúsculas, traços, espaços e os enganos O→0, I/L→1.
- **O que sai**: protocolo, situação, categoria, datas das mudanças de
  situação (só o dia) e a resposta pública. Nunca a anotação interna, o
  responsável ou a prioridade.
- **Melhor esforço**: o código é gravado depois da RPC de envio (para não
  mexer na assinatura de `submit_evaluation_v2`). Se essa gravação falhar,
  a denúncia já está registrada e a tela avisa que não houve código.

**Resposta pública e mural.** Na ficha da denúncia, "Resposta pública" é
um texto separado da anotação interna (até 600 caracteres), escrito para
quem denunciou. Com a denúncia resolvida, dá para publicar no mural
"Você falou, nós fizemos", que aparece no Avaliar. O mural mostra a
categoria, **o que foi relatado** e a resposta. O texto original da denúncia
pode ter nome, horário ou descrição de alguém e nunca sai sozinho: o que
aparece é um **resumo público** (`report_public_summary`, até 300
caracteres, `sql/033`) que o painel escreve na mesma ficha — o botão "Usar
o texto do relato para revisar" copia o original para o campo, mas nada vai
a público sem alguém do painel ler e salvar. A primeira versão do mural
mostrava só categoria e resposta, e quem lia não sabia do que a resposta
falava ("Trocamos o balcão" — por quê?); por isso o resumo passou a ser
obrigatório para publicar (o backend recusa com 400). Publicações
anteriores à 033 continuam no mural só com a resposta, até alguém editar.
Quem acompanha pelo código não recebe o resumo: já sabe o que denunciou.
Se a denúncia voltar a ficar em aberto,
sai do mural sozinha (a consulta filtra por resolvida); o banco recusa
mural sem resposta (`evaluations_report_on_mural_check`). A mudança entra
no log do super admin (`denuncia_resposta_publica`).

Não há push quando a denúncia é resolvida: ligar a inscrição de push do
aparelho à denúncia criaria um elo entre um identificador de aparelho e a
denúncia, o que o RF14 evita.

## Refeições servidas e resto-ingesta (RF09–RF11) — removida em 11/2026

> **Removida.** Em 05/11/2026 a dupla decidiu tirar a funcionalidade do
> sistema: saíram a tela Cardápio → "Produção e resto", o bloco do
> Dashboard, os indicadores do relatório mensal e a rota `/production`;
> a tabela foi apagada pela `sql/031_drop_meal_production.sql`. O texto
> abaixo fica como registro do que foi feito e por quê.

O dashboard cruzava prato com satisfação, mas faltavam dois números que a
gestão de restaurante coletivo usa de verdade:

- **Refeições servidas** → **taxa de participação real** (avaliações ÷
  refeições servidas). Só entram na conta as refeições com o número de
  servidas registrado, para não dividir avaliações de um dia por servidas
  de outro.
- **Peso distribuído e peso do resto** (o que volta no prato) → **índice
  de resto-ingesta** (resto ÷ distribuído, em %) e **resto por pessoa**
  (g). A referência usual em gestão de restaurante coletivo é de até 10%:
  até ela o card fica verde; até 1,5× a referência, amarelo; acima, vermelho
  (`REST_INDEX_LIMIT`, `types/production.ts`). Vale conferir o valor com a
  nutricionista do RU.
- **Sobra limpa** (produzido e não servido), opcional, por pessoa.

**Entrada.** Cardápio → "Produção e resto": a grade da semana (7 dias × 3
refeições), com o índice e o resto por pessoa calculados enquanto a pessoa
digita; vírgula decimal aceita; salva só as refeições que mudaram, e apagar
todos os campos de uma refeição apaga o registro. Tudo opcional: dá para
começar só com as servidas. Quem registra é quem tem a aba Cardápio
(`PUT /production`, auditado como `producao_registrada`); o banco recusa
resto maior que o distribuído.

**Dashboard.** O relatório ganhou `production` (`buildProductionReport`,
`production-rules.ts`, regras puras com testes): os 4 números, o recorte
por refeição e a tabela **pratos: resto × nota**, do maior resto para o
menor, com o selo "nota baixa e muito resto" quando o índice passa da
referência e a nota fica abaixo da meta — é o prato que pede revisão do
cardápio. Sem registro no período, o painel explica onde registrar. Se a
consulta da produção falhar, o dashboard sai sem esse bloco em vez de
cair inteiro.

A importação da catraca ficou de fora: o formato do arquivo da catraca do
RU ainda não é conhecido. Quando for, é um parser que gera o mesmo `PUT
/production`.

## Temas dos comentários por regras locais, não por IA (RF08, RF09) — removida em 11/2026

> **Removida.** Em 05/11/2026 a dupla decidiu tirar a funcionalidade do
> sistema: saíram o painel "Temas dos comentários" do Dashboard, a seção do
> relatório mensal, o editor em Perguntas e a rota `/comment-themes`; a
> tabela foi apagada pela `sql/032_drop_comment_themes.sql`. Só o
> `normalizeText` ficou, em `utils/text.ts`, porque o catálogo de pratos o
> usa. O texto abaixo fica como registro do que foi feito e por quê.

Ninguém lê centenas de comentários um por um. O Dashboard ganhou "Temas dos
comentários": quantos comentários do período caíram em cada tema, a
variação contra o período anterior de mesmo tamanho e até 2 trechos de
exemplo por tema.

**Por que regras locais.** Decisão do projeto (11/2026): classificar com um
modelo de IA mandaria o texto anônimo para um serviço externo, o que pediria
aval da CIAE e menção na política de privacidade (LGPD). Com palavras-chave
no próprio backend (`utils/themes.ts`), nenhum texto sai do sistema e não
há custo. Nos 298 comentários de produção (01/11/2026), os 9 temas
iniciais da `027` classificaram 72%.

**Como casa.** Sem acento e sem diferenciar maiúsculas; cada palavra-chave
casa com o **começo** de uma palavra do comentário ("salgad" pega "salgado"
e "salgada"; frases como "sem sal" também valem). Palavras curtas que
começam outras viram frase ("dura" pegaria "durante", então entra "carne
dura"). Limites conhecidos: não entende negação ("não estava frio" conta
como temperatura) nem ironia. Os temas e as palavras são editáveis em
Perguntas → Temas dos comentários (auditado como `tema_criado` e
`tema_alterado`).

**O "tom" vem da avaliação, não do texto.** Em vez de adivinhar se o
comentário é elogio ou crítica por um dicionário de palavras, o painel diz
quantos comentários de cada tema vieram de avaliações com algum problema
relatado (resposta negativa ou denúncia). É o que a pessoa marcou, não uma
inferência. A variação contra o período anterior fica em cor neutra:
subir é bom em "Elogio" e ruim em "Temperatura".

**Quem vê o quê.** As contagens são do Dashboard; os trechos de exemplo só
saem para quem já lê comentários (aba Histórico ou Denúncias) — a
nutricionista só com o Dashboard vê os números, não os textos. O cálculo é
sob demanda, sem guardar classificação no banco: mudar uma palavra-chave
vale na hora para todo o histórico.

## Relatório mensal para a CIAE, com aviso no painel (RF10)

A aba **Relatório mensal** (mesma permissão do Dashboard) põe o mês numa
página: frases de resumo tiradas dos números, índice e avaliações contra o
mês anterior, denúncias (resolvidas, em aberto, fora do prazo), dimensões
com variação e motivo mais citado, melhores e piores pratos, principais
problemas e refeições críticas. "Salvar em PDF" usa
a impressão do navegador, como o Dashboard. Abre no último mês fechado;
o mês em andamento aparece marcado como parcial.

**Monta-se no navegador, com os mesmos relatórios do Dashboard**
(`/evaluations/report` do mês e do anterior),
então os números batem com o painel e não há cálculo duplicado.

**Aviso sem job agendado.** Do dia 1 ao dia 7 de cada mês, quem tem o
Dashboard vê no painel "O relatório mensal de outubro está pronto", até
abrir ou dispensar (guardado no navegador). A primeira ideia era um job no
dia 1º, mas como o relatório é calculado na hora a partir dos dados, o job
não acrescentaria nada além de um cron, um segredo e uma tabela. Se a CIAE
quiser um registro **congelado** do mês (números que não mudam se alguém
editar algo depois), aí vale um job que grave um snapshot.

E-mail ficou de fora por decisão do projeto: depende de um serviço de
envio (SMTP ou Resend) que ainda não existe.

## Revisão de usabilidade no celular (11/2026 — RNF Usabilidade, Responsividade)

Todas as telas (públicas e do painel) foram abertas em Chrome headless com
viewport de celular (320, 360, 390 e 412 px, toque ligado) contra uma API
falsa com textos compridos, medindo quatro coisas por tela: estouro
horizontal, alvo de toque menor que 44 px, campo com fonte menor que 16 px e
texto menor que 12 px. Nenhuma tela estourava na horizontal; o que mudou:

- **Zoom do iOS ao focar um campo.** O Safari amplia a página quando o campo
  tem fonte menor que 16 px e não volta sozinho. Os campos compactos (filtros
  do painel, data do cardápio, grade da semana) usavam 13–15 px; em
  `@media (pointer: coarse)` todos passam a `1rem`. No desktop continuam
  compactos.
- **Alvos de toque.** O bloco `pointer: coarse` que já existia ganhou os
  controles que faltavam: marca do cabeçalho, caixas de seleção, interruptor,
  chips de itens fixos e campos da grade (>= 44 px). Links-botão no meio do
  texto ("alterar meta", protocolo do cartão da denúncia) crescem com
  `padding` + `margin` negativa: a área de toque aumenta sem empurrar o
  layout.
- **Abas do painel escondidas.** Em 360 px cabiam exatamente quatro abas
  cheias, sem nenhuma pista de que havia outras quatro para o lado. As abas
  ficaram mais estreitas (a próxima aparece cortada), a borda do lado em que
  ainda há abas esmaece (`data-more-start`/`data-more-end`, postos pelo hook
  `useScrollEdges` e usados numa `mask-image`) e a aba ativa rola para o
  centro da faixa. Mantivemos a faixa rolável em vez de uma grade 4×2: ela
  custa metade da altura em toda tela do painel.
- **Semana do cardápio como lista, não tabela.** O quadro da semana (dias nas
  colunas, como o PDF do RU) mostrava dois dias por vez em 360 px e pedia
  rolar para o lado e para baixo ao mesmo tempo. Abaixo de 720 px a visão
  "Semana" passa a ser o `WeekList`: um cartão por dia, na vertical, com a
  refeição escolhida inteira (prato, guarnição, saladas, acompanhamentos,
  sobremesa e as declarações de lácteos/glúten), rótulo e conteúdo na mesma
  linha para a semana caber em poucas telas. Os itens fixos, iguais a semana
  toda, aparecem uma vez no topo (só entram no cartão quando algum dia tem
  lista diferente); o seletor Café/Almoço/Jantar fica preso abaixo do
  cabeçalho enquanto a lista rola; e o cartão inteiro abre o dia. É outra
  marcação, não só outro CSS, então a escolha é feita em JS
  (`useMediaQuery`) — renderizar as duas e esconder uma duplicaria o
  conteúdo para leitor de tela. A tabela continua no desktop, com a borda
  esmaecida quando os sete dias não cabem.
- **Menos rolagem até o conteúdo.** Os filtros do Dashboard/Histórico/Logs
  empilhavam um campo por linha (uma tela inteira antes do primeiro número);
  até 560 px viram duas colunas (De | Até, Refeição | Indicador), com os
  seletores de texto longo na linha toda (`field--wide`). Em 320 px as datas
  voltam a ocupar a linha inteira — `dd/mm/aaaa` a 16 px não cabe em meia.
  O título "Painel administrativo" cabe numa linha, e as respostas de cada
  avaliação no Histórico ficam em duas colunas (a grade pedia 296 px e o
  cartão tem 294 em 360 px, então caía para uma).
- **Escala de 5 opções.** "Péssimo" em negrito saía do botão em 360 px e, em
  320 px, a quinta opção caía sozinha na segunda linha. Até 400 px os botões
  perdem o respiro lateral; até 350 px a grade aceita colunas menores.
- **Trocar de tela começa do topo.** O app troca de aba sem recarregar, então
  a rolagem ficava onde estava: quem lia o cardápio até o fim e tocava em
  "Avaliar" caía no meio do formulário. `App.tsx` chama `window.scrollTo(0, 0)`
  quando a aba muda (não na abertura, para não brigar com a restauração do
  navegador num refresh).
- **Texto mínimo de 12 px.** `--text-xs` foi de 0,72 para 0,75 rem, e os
  selos menores que isso (lácteos/glúten, "hoje", badges) subiram junto.
- **Detalhes.** E-mail comprido quebra dentro do cartão em Usuários;
  diálogos usam `100dvh` (a barra do navegador que some e aparece não corta
  o rodapé); a gaveta da denúncia respeita a área segura; `scroll-padding`
  evita foco e âncoras atrás do cabeçalho fixo e da barra inferior; teclado
  numérico (`inputMode`) nos campos de número; realce de toque na cor
  institucional.

O que ficou como está, de propósito: as pílulas dos dias no cardápio têm
38–43 px de largura em telas de até 360 px (sete numa linha, 69 px de
altura) — dividir a semana em duas linhas custaria mais do que os poucos
pixels que faltam.

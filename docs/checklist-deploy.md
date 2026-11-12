# Checklist de deploy (Vercel + Supabase)

Passo a passo do deploy do RU Sistema. **Já em produção**: Vercel CLI linkada
nos dois diretórios (`backend/` e `frontend/`) e deploy automático via
integração com o GitHub a cada push em `main`. Este documento fica como
referência em caso de reconfiguração (ex.: outro integrante, nova máquina,
projeto Vercel recriado).

> Por que este checklist existe à parte do deploy em si: os passos de
> link/login na Vercel dependem de uma sessão autenticada (login OAuth
> interativo) e são feitos à mão — ficam registrados aqui para repetir numa
> máquina nova sem redescobrir a ordem.

## 1. Migrations no Supabase

Conferir se todas as migrations de `backend/sql/` já foram rodadas no
projeto Supabase, **na ordem numérica** (ver `backend/sql/README.md`).

Situação conferida no Supabase em 01/10/2026: **nenhuma pendente**
— 001 a 011 aplicadas. A 004 (índices de FK) e a 005 (policies de
`profiles` com `(select auth.uid())`) foram rodadas pelo SQL Editor, por
isso não aparecem no histórico de migrations do Supabase
(`supabase_migrations`); o efeito delas foi conferido direto no banco
(índice `menu_entries_created_by_id_idx` e as duas policies reescritas).
A 011 (`notifications` + `push_subscriptions`, RF15) foi aplicada no Supabase.

A 022 (papel `nutricionista` + `profiles.permissions`, RF12) foi aplicada
no Supabase em 23/10/2026, **antes** do deploy do código que lê a coluna.
Conferido no catálogo: `profiles_role_check` aceita os três papéis, os 4
perfis existentes ficaram com `permissions = '{}'` e `update_report` aceita
nutricionista com a aba Denúncias, continuando executável só pela
`service_role`.

A 023 (`profiles.is_super_admin` + `admin_audit_log.actor_name`, RF12) foi
aplicada no Supabase em 01/11/2026, **antes** do deploy do código que lê a
coluna. Conferido no catálogo: check `profiles_super_admin_is_admin_check`,
coluna `actor_name` e índice `admin_audit_log_action_created_at_idx` criados;
`anon` continua sem acesso a `admin_audit_log`. Uma conta marcada como super
admin (promovida a admin junto, como o check exige) — para marcar outra, ver
"Super admin e log do painel" em [decisoes-tecnicas.md](decisoes-tecnicas.md).

As 024–027 (RPC do relatório agregado, acompanhamento da denúncia, produção e
resto-ingesta, temas dos comentários) foram aplicadas no Supabase em
02/11/2026, **antes** do deploy do código. Antes de aplicar, cada uma rodou
em produção numa transação desfeita (checks recusando o que devem, 9 temas
iniciais); depois, `npm run compare-report -w backend -- 2026-08-01
2026-11-30` conferiu a RPC contra o JS nas 1.602 avaliações (6 combinações
de filtro, todas iguais). O catálogo mostrou a RPC executável por `anon` —
o default da 021 não vale para funções (ver `backend/sql/README.md`) — e o
execute foi revogado na hora; todas as funções do `public` ficaram só com
a `service_role`, e `anon`/`authenticated` sem acesso às tabelas novas.

A 028 (lista de indicadores das perguntas, RF05) foi aplicada no Supabase em
03/11/2026, **antes** do deploy do código. Conferido: 7 indicadores criados
a partir das `dimension` existentes, as 7 perguntas com `indicator_id` e
`dimension` igual ao nome do indicador, gatilhos sem execute para `anon`.
Os gatilhos usam `create or replace trigger` (Postgres 14+), sem `drop`.

A 029 (catálogo de pratos) foi aplicada no Supabase em 04/11/2026, **antes** do
deploy do código. A primeira tentativa parou em `column reference "value" is
ambiguous` (a coluna de saída de `jsonb_array_elements_text` também se chama
`value`, como `app_settings.value`) e não deixou nada no banco — a migration
roda numa transação; o arquivo passou a usar alias de coluna (`as f(item)`).
Depois de aplicada: 114 pratos (52 carne, 33 guarnição, 9 saladas, 16
sobremesas, 4 fixos — os dos quadros de 28/09 a 08/11 mais os que já estavam
em `menu_entries`), `dish_name_key` e `dishes` sem acesso para `anon`.

A 030 (`dish_usage`, vezes de cada prato no cardápio) foi aplicada no Supabase
em 04/11/2026, **antes** do deploy do código. O corpo rodou antes como
consulta só de leitura em produção (252 refeições; todo nome usado casou com
o catálogo); depois de aplicada, os mesmos totais por seção, e `anon` e
`authenticated` sem execute.

As 031 e 032 (removem `meal_production` e `comment_themes`) foram aplicadas
no Supabase em 06/11/2026, **depois** do deploy do código que não usa mais as
tabelas, e logo depois de um backup manual (`backup-database.yml`) concluído.
Conferido: as duas tabelas não existem mais e o backend continua respondendo.

A 033 (`report_public_summary`, resumo público da denúncia no mural, RF08)
foi aplicada no Supabase em 12/11/2026, **antes** do deploy do código que lê
a coluna. Conferido no catálogo: coluna `text` com check de 1 a 300
caracteres e nenhum privilégio para `anon`/`authenticated`.

**Limpeza pré-lançamento (06/11/2026)**, feita depois do mesmo backup:
apagadas as 1.048 avaliações da carga simulada (`dedupe_key` com o prefixo
`carga-simulada-`), com respostas, motivos e histórico de denúncia em
cascata, os 8 avisos de teste e **todas as 4 contas** (a pedido da dupla). Ficaram
as 7 avaliações de teste com foto (de 13/10 a 05/11/2026) e os 84 cardápios.
Cardápios, avisos e log do painel referenciam `profiles` com
`on delete set null`, então perderam só o autor. **Sem nenhuma conta, o
primeiro admin precisa ser criado de novo à mão** — ver "Primeiro admin" no
README.

## 2. Deploy do backend na Vercel

Ver o raciocínio completo em
[decisoes-tecnicas.md](decisoes-tecnicas.md#hospedagem-vercel-para-frontend-e-backend-em-vez-de-railwayrender-para-a-api).

1. `vercel login` (uma vez, por integrante que for fazer deploy).
2. Criar um projeto Vercel novo apontando para este repositório, com:
   - **Root Directory**: `backend/`
   - **Build Command**: deixar em branco / automático — não configurar
     `tsc` nem apontar para `dist/index.js` (a Vercel empacota
     `backend/src/index.ts` direto, zero-config Express; ver
     decisoes-tecnicas.md).
3. Variáveis de ambiente do projeto (Settings → Environment Variables),
   iguais às de `backend/.env.example`:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (nunca commitar — só aqui e em
     `backend/.env` local)
   - `ALLOWED_ORIGINS` — a URL do frontend implantado (passo 3), ex.:
     `https://ru-sistema.vercel.app`. Pode ter mais de uma origem
     separada por vírgula (ex.: incluir também a URL de preview).
   - `FRONTEND_URL` — mesma URL do frontend implantado, usada como
     `redirectTo` nos e-mails de redefinição de senha e de convite (RF12).
   - Opcional, para notificações push no aparelho (RF15):
     `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT`. Gerar o
     par uma vez com `npx web-push generate-vapid-keys` (a privada nunca
     vai para o frontend nem para o git) e `VAPID_SUBJECT` com um contato
     de quem envia, ex. `mailto:<e-mail da equipe>`. **Não trocar o par
     depois** — invalida todas as inscrições. Sem as três, os avisos do
     admin aparecem só no sino do app.
4. No painel do Supabase: Authentication → URL Configuration → Redirect
   URLs → adicionar essa mesma URL do frontend. Sem isso o Supabase recusa
   o redirect e os links de redefinição de senha e de convite quebram
   silenciosamente.
5. Deploy. Validar: `GET https://<backend>.vercel.app/health` deve
   devolver `{"status":"ok"}`.

## 3. Deploy do frontend na Vercel

1. Criar um segundo projeto Vercel, mesmo repositório:
   - **Root Directory**: `frontend/`
   - Framework preset: Vite (detecção automática deve funcionar).
2. Variável de ambiente:
   - `VITE_API_URL` — a URL do backend implantado no passo 2 (ex.:
     `https://ru-sistema-api.vercel.app`).
3. Deploy. Validar:
   - A tela Cardápio carrega sem erro de CORS no console do navegador
     (se der erro de CORS, conferir se `ALLOWED_ORIGINS` no backend inclui
     exatamente essa URL do frontend, sem barra final).
   - Login admin funciona (`AdminLogin` → `POST /auth/login` via API).

## 4. Secret do GitHub Actions (backup do banco)

O workflow `.github/workflows/backup-database.yml` roda todo dia de
madrugada e **falha explicitamente** sem o secret `SUPABASE_DB_URL`.
Situação em 16/10/2026: secret cadastrado em 26/09/2026 e backups diários
rodando (artifacts na aba Actions). Os passos abaixo ficam para o caso de
reconfiguração.

1. Pelo terminal (não cole a connection string em chat nem em arquivo):
   `gh secret set SUPABASE_DB_URL` e cole o valor quando ele pedir. Ou pelo
   GitHub: Settings → Secrets and variables → Actions → New repository
   secret.
2. Valor: a connection string do **Session pooler** (não a conexão direta).
   Supabase → botão **Connect** → aba "Connection String" → Method:
   **Session pooler** → copie e troque `[YOUR-PASSWORD]` pela senha do banco
   (`postgresql://postgres.<ref>:<senha>@<host-do-pooler>:5432/postgres`).
   Por quê: o host direto do banco (`db.<ref>.supabase.co`) só tem endereço
   IPv6 no plano gratuito (conferido por DNS: só registro AAAA) e os runners
   do GitHub Actions só têm IPv4 — a conexão direta falha com "Network is
   unreachable". Se a senha tiver caracteres especiais (`@ : / # ?`), ou
   você a codifica na URL ou redefine para uma só com letras e números
   (Project Settings → Database → Reset database password; isso não afeta o
   app, que usa as chaves da API e não a senha do Postgres).
3. Criptografia do dump: gerar uma senha longa (ex.: 6 ou mais palavras
   aleatórias), **guardar no gerenciador de senhas da dupla** (sem ela,
   nenhum backup criptografado restaura) e cadastrar como secret
   `BACKUP_PASSPHRASE` (`gh secret set BACKUP_PASSPHRASE`). Sem esse
   secret o backup continua rodando, mas sem criptografia e com um aviso
   no resumo da execução.
4. Validar: aba Actions → workflow "Backup do banco (Supabase)" → Run
   workflow (dispara manualmente via `workflow_dispatch`) → conferir que
   termina com sucesso e gera um artifact `.dump.gpg` (ou `.dump`, sem a
   criptografia). Para restaurar, ver
   [decisoes-tecnicas.md](decisoes-tecnicas.md#como-restaurar-a-partir-de-um-dump-baixado).

Duas armadilhas que já apareceram:

- **Versão do `pg_dump`:** ele se recusa a dumpar um servidor de versão maior
  que a dele (`aborting because of server version mismatch`). O runner do
  GitHub vem com o cliente 16 e o Supabase está no Postgres 17, então o
  workflow instala o cliente 17 pelo repositório oficial do PostgreSQL
  (`PG_MAJOR` em `backup-database.yml`). Se o Supabase mudar de versão
  major, atualize essa variável.
- **O dump é um artifact do GitHub Actions e contém as contas**
  (`auth.users`, com e-mails e hashes de senha) e todas as avaliações. Por
  isso ele não leva mais sessões e tokens do Supabase Auth e é
  criptografado com o `BACKUP_PASSPHRASE` (passo 3). Os artifacts gerados
  **antes** dessa mudança (até 10/2026) são `.dump` sem criptografia e com
  os tokens da época: se o repositório for ficar público (ex.: para a
  apresentação), apague esses artifacts antes (Actions → execução →
  Artifacts → lixeira).

O secret também ajuda a manter o projeto acordado (ver seção 7), mas quem
cumpre esse papel de forma independente é o workflow `keep-alive.yml`, que
não precisa de secret nenhum.

## 5. Advisors do Supabase — o que foi checado

Rodado no Supabase em 2026-09-10, projeto `ru-sistema`
(`smlsuwvrvjelzgsplrou`). Nada aqui bloqueia o deploy; documentado pra
vocês decidirem o que tratar.

**Segurança**

- ⚠️ **Leaked password protection desabilitado** — o Supabase Auth pode
  checar senhas de cadastro/login contra a base de senhas vazadas
  (HaveIBeenPwned) e recusar as comprometidas. Hoje está desligado. É
  configuração de dashboard, não SQL: Authentication → Policies (ou
  Providers, dependendo da versão do painel) → ativar "Leaked password
  protection". **Só existe no plano Pro ou acima** (conferido na doc do
  Supabase em 01/10/2026) — no plano gratuito, atual do projeto, o aviso
  continua aparecendo e não há o que fazer além de exigir senha forte
  (mínimo de caracteres e tipos obrigatórios, na mesma tela).
- ℹ️ As tabelas de avaliação da migration 007 (`questions`, `evaluations`
  etc.) e as de notificação da 011 (`notifications`, `push_subscriptions`)
  têm RLS ligado mas nenhuma policy — **isso é
  intencional**, não um bug: o backend só acessa essa tabela via service
  role (que ignora RLS), e sem nenhuma policy a chave anônima não
  consegue ler nem escrever nada na tabela, que é o comportamento querido
  (toda regra de acesso fica no backend, ver
  [decisoes-tecnicas.md](decisoes-tecnicas.md)). Só citado aqui pra não
  soar como pendência se aparecer de novo no advisor.

**Performance**

- 📝 **Índices de FK ausentes** e **RLS re-avaliando `auth.uid()` por
  linha** em `public.profiles` — as duas correções viraram migration
  (`004_add_fk_indexes.sql` e `005_optimize_profiles_rls.sql`, seção 1
  acima), ainda por rodar no SQL Editor. Baixo impacto na escala de um RU
  (poucas linhas em `profiles`, poucas centenas de linhas em
  `menu_entries`/`evaluations`), sem urgência.
- ✅ **Avaliação por dimensões no ar** (deploy de 28/09/2026): migrations
  `006`, `007` e `008_drop_reviews.sql` aplicadas no Supabase; a tabela
  antiga `reviews` foi removida (estava vazia).
- ✅ **Denúncia com fotos no ar** (deploy de 28/09/2026): migrations `009` e
  `010` aplicadas; bucket privado `evaluation-attachments` criado.
- ✅ **Notificações (RF15)**: migration `011` aplicada em 01/10/2026 (tabelas
  vazias até o deploy do código). O advisor marca os índices novos como
  "não usados" (`unused_index`, INFO) — esperado até o envio de avisos
  entrar em uso; não remover.

## 6. Checklist manual de PWA (não dá pra automatizar daqui)

Depois do frontend implantado, abrir a URL de produção num celular de
verdade (Android/Chrome ou iOS/Safari) e conferir:

- O navegador oferece "Adicionar à tela inicial" / "Instalar app".
- Depois de instalado, o ícone e o nome batem com a identidade visual
  (ver `frontend/public/` e `vite.config.ts` → `manifest`).
- O app abre em modo standalone (sem barra de endereço do navegador).
- Uma segunda visita com o celular em modo avião ainda carrega a casca do
  app (cache do service worker gerado pelo `vite-plugin-pwa`), mesmo que
  os dados do cardápio/avaliações não atualizem offline.

## 7. Projeto Supabase pausado (plano gratuito) — o que fazer

O plano gratuito do Supabase **pausa o projeto depois de ~7 dias sem
atividade**. Aconteceu em setembro de 2026: duas semanas sem acesso e o app
inteiro saiu do ar.

**Como reconhecer:**

- `GET /menu`, `GET /menu/latest` e outras rotas de dados dão **500**;
- login e rotas autenticadas dão **503** ("Serviço de autenticação
  indisponível") — desde a correção de set/2026 o backend não confunde mais
  isso com senha errada (401);
- `curl https://<ref>.supabase.co/auth/v1/health` responde
  `Project paused. Please unpause the project before proceeding.`

**Como resolver:**

1. Supabase dashboard → projeto `ru-sistema` → **Restore project**. Os dados
   ficam preservados (projetos pausados podem ser restaurados por até 90
   dias).
2. A restauração leva ~2 minutos. Nesse intervalo o gateway já responde 401
   ("No API key") mas o banco ainda não: as rotas continuam dando 500/503
   (nos logs aparece Cloudflare `521 Web server is down`). Espere e teste de
   novo — não é bug.

**Como prevenir:** o workflow `.github/workflows/keep-alive.yml` faz
`GET /menu/latest` no backend todo dia (uma consulta real ao banco, conta
como atividade). Se o projeto pausar mesmo assim, o job falha e o GitHub
avisa por e-mail. Para trocar a URL do backend sem editar o workflow, crie a
variável de repositório `BACKEND_URL`. **Antes de uma apresentação, abra o
app uma vez** para conferir que está de pé.

## 8. Integração contínua

`.github/workflows/ci.yml` roda `npm ci`, a auditoria das dependências de
produção (`npm audit --omit=dev --audit-level=high`), lint, testes e build a
cada push na `main` e em todo Pull Request. A Vercel publica a `main` de
qualquer jeito, então **olhe a aba Actions**: um X vermelho ali significa
que o que foi publicado tem teste quebrado — ou uma dependência com
vulnerabilidade alta/crítica (corrigir com `npm audit fix` na raiz, rodar
os testes e commitar o `package-lock.json`).

Um segundo job, `secrets`, roda o [gitleaks](https://github.com/gitleaks/gitleaks)
no histórico inteiro a cada push e PR — é o substituto do secret scanning do
GitHub, que em repositório privado só existe no plano pago (conferido em
06/11/2026: a API responde "Secret scanning is not available for this
repository"). Pelo mesmo motivo **não há proteção de branch na `main`**
(precisa de GitHub Pro ou repositório público): a regra "merge só com CI
verde" é combinada da dupla, ver [CONTRIBUTING.md](../CONTRIBUTING.md).

Dependências: `.github/dependabot.yml` abre PRs semanais agrupados (produção,
desenvolvimento e GitHub Actions); alertas e PRs de segurança saem na hora.

## 9. Notificações (RF15) — passo a passo do primeiro uso

1. ~~Rodar `backend/sql/011_create_notifications.sql` no Supabase~~ —
   feito em 01/10/2026.
2. ~~Gerar as chaves VAPID e cadastrar as três variáveis no projeto do
   backend (seção 2). Redeploy do backend.~~ — feito em 01/10/2026
   (Production e Preview; `VAPID_PRIVATE_KEY` como _sensitive_;
   `VAPID_SUBJECT` = URL do frontend). O par está também no `backend/.env`
   local de quem gerou — copiar de lá se outro ambiente precisar.
3. ~~Validar:~~ conferido em 01/10/2026: `GET https://<backend>/notifications/push/config` deve devolver
   `{"enabled":true,"publicKey":"..."}`.
4. No celular (Android/Chrome ou iPhone com o app na Tela de Início): abrir
   o app → sino → "Receber avisos neste aparelho" → permitir.
5. Admin → Avisos → enviar um aviso de teste. O resultado deve dizer
   "Push entregue em 1 aparelho", a notificação deve chegar com o app
   fechado e, tocando nela, abrir o app na aba escolhida.

## 10. Limpeza de fotos de avaliação (90 dias) — passo a passo do primeiro uso

Decisão da CIAE (10/2026): fotos de avaliação/denúncia são guardadas por 90
dias, com permissão de download — ver
[decisoes-tecnicas.md](decisoes-tecnicas.md#canal-avaliar--denunciar-com-fotos).

1. Gerar um segredo: `openssl rand -hex 32` (ou qualquer string longa e
   aleatória).
2. Cadastrar o MESMO valor em dois lugares:
   - Variável de ambiente `ATTACHMENTS_CLEANUP_SECRET` no projeto do
     backend na Vercel (seção 2) — Production e Preview, como _sensitive_.
     Redeploy do backend depois.
   - Secret `ATTACHMENTS_CLEANUP_SECRET` no GitHub (Settings → Secrets and
     variables → Actions), pro workflow
     `.github/workflows/cleanup-attachments.yml`.
3. Validar: aba Actions → "Limpeza de fotos de avaliação (90 dias)" → Run
   workflow (`workflow_dispatch`) → conferir que termina com sucesso e a
   resposta é `{"removed": N}` (N pode ser 0, se não houver nada vencido
   ainda).
4. Sem os dois segredos cadastrados IGUAIS, o endpoint devolve 503 e o
   workflow falha explicitamente — nunca roda "sem fazer nada" por engano.

## 11. Segurança — passos nos painéis (revisão de 10/2026)

O código da revisão de segurança (contas só por convite, sessões que
terminam, CSP, banco fechado para a chave anônima — ver
[decisoes-tecnicas.md](decisoes-tecnicas.md), seção "Segurança em camadas")
depende de ajustes que só dá para fazer nos painéis:

1. ~~**Migration `021`** (`backend/sql/021_revoke_data_api_privileges.sql`)
   aplicada no Supabase~~ — feito em 16/10/2026. Conferido no
   catálogo: `anon`/`authenticated` sem nenhum privilégio em tabela, coluna,
   sequência ou função do `public`; a `service_role` continua com todas as
   tabelas e as 7 funções; backend de produção respondendo normalmente e
   advisor de segurança sem nada novo (só os avisos já conhecidos da seção
   5).
2. ~~**SMTP próprio no Supabase**~~ — feito em 06/11/2026 pela Management API: Gmail do projeto (`ru.sistema.ararangua@gmail.com`, `smtp.gmail.com:587`, senha de app em `backend/.env` como `SMTP_PASS` — guardar também no gerenciador de senhas da dupla), remetente "RU Sistema". Ao ligar o SMTP o Supabase deixou o limite em 2 e-mails/hora; subido para 30 (`rate_limit_email_sent`). Primeiro admin (admin + super admin) convidado nesse mesmo e-mail. Original: (Authentication → Emails → SMTP Settings).
   Sem ele, o Supabase só manda e-mail (convite e "Esqueci minha senha")
   para quem é membro da organização no painel do Supabase — qualquer outro
   endereço falha com "Email address not authorized", e o convite responde
   com essa explicação. Serve qualquer serviço SMTP: o da UFSC, se a TI
   liberar, ou um serviço de e-mail transacional com plano gratuito (o
   volume do RU é pequeno). Preencher host, porta, usuário, senha e o
   remetente.
3. ~~**Desligar o cadastro aberto**~~ — feito em 06/11/2026 pela Management API (conferido: `/auth/v1/signup` responde `signup_disabled`; senha mínima do Supabase alinhada com a do app, 8 caracteres): Authentication → Sign In / Providers →
   "Allow new users to sign up" desligado. O app não tem mais "Criar conta",
   mas a API do Supabase Auth aceitaria cadastro direto com a chave
   anônima. Convites continuam funcionando com isso desligado.
4. ~~**E-mail de convite em português**~~ — feito em 06/11/2026, junto com o de redefinição de senha (no plano gratuito o Supabase só deixa editar templates **depois** do SMTP próprio — a API responde 400 antes disso): Authentication → Emails → Templates
   → "Invite user". Sugestão:
   - Assunto: `Convite para o painel do RU Sistema`
   - Corpo:

     ```html
     <h2>Convite para o painel do RU Sistema</h2>
     <p>Você recebeu um convite para o painel administrativo do RU Sistema (UFSC Araranguá).</p>
     <p><a href="{{ .ConfirmationURL }}">Criar minha senha</a></p>
     <p>
       O link vale por pouco tempo e só pode ser usado uma vez. Se não funcionar, use "Esqueci minha
       senha" na tela de login do painel.
     </p>
     ```

   Se o modelo "Reset Password" ainda estiver em inglês, vale traduzir
   também.

5. ~~**Redirect URLs**~~ — conferido em 06/11/2026: Site URL e Redirect URLs já apontam para `https://ru-sistema-frontend.vercel.app` (Authentication → URL Configuration): a URL do
   frontend (`FRONTEND_URL`) precisa estar na lista — agora vale também
   para o link de convite (seção 2, passo 4).
6. **`BACKUP_PASSPHRASE`** no GitHub (seção 4, passo 3).
7. **Contas antigas**: contas criadas pelo cadastro público continuam
   existindo. Revisar a aba Usuários e rebaixar quem não deve ter acesso;
   conta de teste com papel admin é a primeira a sair.
8. **CSP x URLs**: se a URL do backend ou o projeto do Supabase mudarem,
   atualizar `connect-src`/`img-src` em `frontend/vercel.json` — senão o
   navegador bloqueia as chamadas à API e as fotos das denúncias.
9. ~~Opcional~~ feito em 06/11/2026: GitHub → Settings → Code security → ligar "Dependabot alerts"
   e "Dependabot security updates" (avisa e abre PR quando sai correção de
   vulnerabilidade numa dependência).

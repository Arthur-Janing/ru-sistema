# Checklist de deploy (Vercel + Supabase)

Passo a passo do deploy do RU Sistema. **Já em produção**: Vercel CLI linkada
nos dois diretórios (`backend/` e `frontend/`) e deploy automático via
integração com o GitHub a cada push em `main`. Este documento fica como
referência em caso de reconfiguração (ex.: outro integrante, nova máquina,
projeto Vercel recriado).

> Por que este checklist foi escrito por fora do deploy em si: o ambiente que
> preparou boa parte do código (Claude Code) não tem sessão da Vercel
> autenticada nem acesso interativo pra login OAuth — os passos de link/login
> abaixo foram rodados por vocês, não por ele.

## 1. Migrations pendentes no Supabase

Conferir se todas as migrations de `backend/sql/` já foram rodadas no SQL
Editor do projeto Supabase, **na ordem numérica** (ver
`backend/sql/README.md`). Neste momento existem duas migrations novas
pendentes — nenhuma delas muda comportamento nem é bloqueante pro app
funcionar, então rodar quando for conveniente:

- `backend/sql/004_add_fk_indexes.sql` — índices de cobertura para as
  foreign keys `menu_entries.created_by_id` e `reviews.user_id` (apontado
  pelo advisor de performance do Supabase, `unindexed_foreign_keys`).
  Idempotente (`create index if not exists`).
- `backend/sql/005_optimize_profiles_rls.sql` — reescreve as duas policies
  de `profiles` trocando `auth.uid()` por `(select auth.uid())`, mesmo
  comportamento, plano de execução melhor em escala (advisor
  `auth_rls_initplan`). Não apliquei nenhuma das duas direto no banco —
  o Claude Code bloqueia DDL em produção mesmo sob instrução explícita na
  conversa (ver nota no topo deste arquivo); é por isso que ficaram só como
  arquivo aqui.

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
     `redirectTo` no e-mail de redefinição de senha (RF12).
   - Opcional, para notificações push no aparelho (RF15):
     `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT`. Gerar o
     par uma vez com `npx web-push generate-vapid-keys` (a privada nunca
     vai para o frontend nem para o git) e `VAPID_SUBJECT` com um contato
     de quem envia, ex. `mailto:<e-mail da equipe>`. **Não trocar o par
     depois** — invalida todas as inscrições. Sem as três, os avisos do
     admin aparecem só no sino do app.
4. No painel do Supabase: Authentication → URL Configuration → Redirect
   URLs → adicionar essa mesma URL do frontend. Sem isso o Supabase recusa
   o redirect e o link de redefinição de senha quebra silenciosamente.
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

O workflow `.github/workflows/backup-database.yml` já existe e roda todo
dia de madrugada, mas **falha explicitamente** sem o secret — e **está
falhando todo dia desde 18/09/2026** justamente porque o secret nunca foi
cadastrado (`gh secret list` vazio). Ou seja: hoje **não existe nenhum
backup** do banco.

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
3. Validar: aba Actions → workflow "Backup do banco (Supabase)" → Run
   workflow (dispara manualmente via `workflow_dispatch`) → conferir que
   termina com sucesso e gera um artifact `.dump`.

Duas armadilhas que já apareceram:

- **Versão do `pg_dump`:** ele se recusa a dumpar um servidor de versão maior
  que a dele (`aborting because of server version mismatch`). O runner do
  GitHub vem com o cliente 16 e o Supabase está no Postgres 17, então o
  workflow instala o cliente 17 pelo repositório oficial do PostgreSQL
  (`PG_MAJOR` em `backup-database.yml`). Se o Supabase mudar de versão
  major, atualize essa variável.
- **O dump é um artifact do GitHub Actions e contém o banco inteiro**
  (inclusive `auth.users`, com e-mails e hashes de senha). Isso só é
  aceitável enquanto o repositório for **privado** — se um dia virar
  público, tire o backup dos artifacts (ou criptografe o arquivo) antes.

O secret também ajuda a manter o projeto acordado (ver seção 7), mas quem
cumpre esse papel de forma independente é o workflow `keep-alive.yml`, que
não precisa de secret nenhum.

## 5. Advisors do Supabase — o que foi checado

Rodado via MCP do Supabase em 2026-09-10, projeto `ru-sistema`
(`smlsuwvrvjelzgsplrou`). Nada aqui bloqueia o deploy; documentado pra
vocês decidirem o que tratar.

**Segurança**

- ⚠️ **Leaked password protection desabilitado** — o Supabase Auth pode
  checar senhas de cadastro/login contra a base de senhas vazadas
  (HaveIBeenPwned) e recusar as comprometidas. Hoje está desligado. É
  configuração de dashboard, não SQL: Authentication → Policies (ou
  Providers, dependendo da versão do painel) → ativar "Leaked password
  protection". Grátis, recomendo ativar antes da entrega.
- ℹ️ As tabelas de avaliação da migration 007 (`questions`, `evaluations` etc.) têm RLS ligado mas nenhuma policy — **isso é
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

`.github/workflows/ci.yml` roda `npm ci`, lint, testes e build a cada push na
`main` e em todo Pull Request. A Vercel publica a `main` de qualquer jeito,
então **olhe a aba Actions**: um X vermelho ali significa que o que foi
publicado tem teste quebrado.

## 9. Notificações (RF15) — passo a passo do primeiro uso

1. Rodar `backend/sql/011_create_notifications.sql` no SQL Editor do
   Supabase (aditiva: pode ser antes do deploy do código).
2. Gerar as chaves VAPID e cadastrar as três variáveis no projeto do
   backend (seção 2). Redeploy do backend.
3. Validar: `GET https://<backend>/notifications/push/config` deve devolver
   `{"enabled":true,"publicKey":"..."}`.
4. No celular (Android/Chrome ou iPhone com o app na Tela de Início): abrir
   o app → sino → "Receber avisos neste aparelho" → permitir.
5. Admin → Avisos → enviar um aviso de teste. O resultado deve dizer
   "Push entregue em 1 aparelho", a notificação deve chegar com o app
   fechado e, tocando nela, abrir o app na aba escolhida.

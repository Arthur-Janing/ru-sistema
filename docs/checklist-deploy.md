# Checklist de deploy (Vercel + Supabase)

Passo a passo pra colocar o RU Sistema no ar. Ninguém rodou isso ainda de
verdade — este documento existe pra vocês seguirem uma vez só e depois usarem
como referência em caso de reconfiguração (ex.: outro integrante, nova
máquina).

> Por que este checklist existe em vez de já estar implantado: o ambiente que
> preparou o código (Claude Code) não tem uma sessão da Vercel autenticada
> nem acesso interativo pra fazer o login OAuth — só quem tem a conta pode
> rodar os passos abaixo.

## 1. Migrations pendentes no Supabase

Antes do primeiro deploy, conferir se todas as migrations de
`backend/sql/` já foram rodadas no SQL Editor do projeto Supabase, **na
ordem numérica** (ver `backend/sql/README.md`). Neste momento existe uma
migration nova pendente:

- `backend/sql/004_add_fk_indexes.sql` — índices de cobertura para as
  foreign keys `menu_entries.created_by_id` e `reviews.user_id` (apontado
  pelo advisor de performance do Supabase, `unindexed_foreign_keys`).
  Idempotente (`create index if not exists`), segura de rodar a qualquer
  momento.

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
4. Deploy. Validar: `GET https://<backend>.vercel.app/health` deve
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
dia às 00h (Brasília), mas **falha explicitamente** sem o secret:

1. No GitHub: Settings → Secrets and variables → Actions → New repository
   secret.
2. Nome: `SUPABASE_DB_URL`. Valor: Supabase → Project Settings → Database
   → Connection string → URI (`postgresql://postgres:<senha>@<host>:5432/postgres`).
3. Validar: aba Actions → workflow "Backup do banco (Supabase)" → Run
   workflow (dispara manualmente via `workflow_dispatch`) → conferir que
   termina com sucesso e gera um artifact `.dump`.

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
- ℹ️ `public.reviews` tem RLS ligado mas nenhuma policy — **isso é
  intencional**, não um bug: o backend só acessa essa tabela via service
  role (que ignora RLS), e sem nenhuma policy a chave anônima não
  consegue ler nem escrever nada na tabela, que é o comportamento querido
  (toda regra de acesso fica no backend, ver
  [decisoes-tecnicas.md](decisoes-tecnicas.md)). Só citado aqui pra não
  soar como pendência se aparecer de novo no advisor.

**Performance**

- ✅ **Índices de FK ausentes** — corrigido nesta rodada, ver seção 1
  acima (`backend/sql/004_add_fk_indexes.sql`, ainda por rodar no SQL
  Editor).
- 📝 **RLS re-avalia `auth.uid()` por linha** nas duas policies de
  `public.profiles` (`sql/001_create_profiles.sql`). Otimização sugerida
  pelo Supabase: trocar `auth.uid()` por `(select auth.uid())` nas
  policies, sem mudar o comportamento, só o plano de execução. Baixo
  impacto na escala de um RU (poucas linhas em `profiles`) — não apliquei
  porque mexe em policy existente em produção e o combinado foi não
  alterar policy sem mostrar antes. Fica registrado aqui pra quando
  fizerem uma passada de otimização; SQL de referência:

  ```sql
  drop policy "profiles: usuário lê o próprio perfil" on public.profiles;
  create policy "profiles: usuário lê o próprio perfil"
    on public.profiles for select
    using ((select auth.uid()) = id);

  drop policy "profiles: usuário atualiza o próprio perfil" on public.profiles;
  create policy "profiles: usuário atualiza o próprio perfil"
    on public.profiles for update
    using ((select auth.uid()) = id)
    with check ((select auth.uid()) = id);
  ```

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

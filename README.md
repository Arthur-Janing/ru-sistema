# RU Sistema

[![CI](https://github.com/Arthur-Janing/ru-sistema/actions/workflows/ci.yml/badge.svg)](https://github.com/Arthur-Janing/ru-sistema/actions/workflows/ci.yml)

**Em produção:** [ru-sistema-frontend.vercel.app](https://ru-sistema-frontend.vercel.app)
· API: [ru-sistema-backend.vercel.app](https://ru-sistema-backend.vercel.app/health)

O RU Sistema é uma plataforma web (com abordagem PWA para uso mobile) para
divulgação do cardápio do Restaurante Universitário da UFSC — Campus
Araranguá (unidade Jardim das Avenidas), coleta de avaliações de
satisfação dos usuários (café da manhã, almoço e jantar) e um painel administrativo com
dashboards e relatórios para apoiar a gestão do restaurante. É o projeto da
disciplina DEC0013 – Projeto Integrador I (Engenharia de Computação, UFSC
Campus Araranguá), em parceria com a CIAE do campus, da dupla Arthur (Kobetech) e
Arthur Janing, e cobre o ciclo completo pedido pela proposta da disciplina —
levantamento de requisitos, modelagem de dados e implementação de um backend
próprio sobre banco relacional, no lugar do protótipo de referência (que usa
armazenamento em memória).

## Funcionalidades

- **Cardápio** (RF01–RF04): cadastro e atualização pelo painel, consulta
  pública da semana (segunda a domingo) e por data, com informação
  nutricional.
- **Avaliar / Denunciar** (RF05–RF08, RF14): pesquisa de satisfação anônima
  por refeição, com perguntas configuráveis, comentário ou denúncia e até 3
  fotos.
- **Painel administrativo** (RF09–RF13, RF16): dashboard com gráficos,
  relatórios, histórico, exportação em CSV e gestão de usuários com papéis
  (`admin`, `nutricionista`, `usuario`).
- **Avisos** (RF15): central de notificações no app e Web Push opcional.

A lista completa dos requisitos (RF01–RF16), com o endpoint e a tela que
atendem cada um, está em
[docs/requisitos-rastreabilidade.md](docs/requisitos-rastreabilidade.md).

## Stack

| Camada        | Tecnologia                                                         |
| ------------- | ------------------------------------------------------------------ |
| Frontend      | React + Vite + TypeScript, empacotado como PWA (`vite-plugin-pwa`) |
| Backend       | Node.js + Express + TypeScript                                     |
| Banco e login | Supabase (Postgres + Supabase Auth), acessado só pelo backend      |
| Gráficos      | Recharts                                                           |
| Testes        | Vitest, Testing Library e supertest                                |
| Hospedagem    | Vercel (frontend e backend) e Supabase (banco)                     |

O frontend nunca fala direto com o Supabase: toda leitura e escrita passa
pela API Express, que valida o token e o papel do usuário em cada rota
protegida.

## Documentação

- [docs/visao-geral.md](docs/visao-geral.md) — escopo, requisitos (RF e RNF),
  modelo de dados e identidade visual.
- [docs/arquitetura.md](docs/arquitetura.md) — as camadas (frontend → backend
  → Supabase) e o porquê da separação.
- [docs/requisitos-rastreabilidade.md](docs/requisitos-rastreabilidade.md) —
  cada RF ligado ao endpoint e à tela.
- [docs/decisoes-tecnicas.md](docs/decisoes-tecnicas.md) — decisões não
  óbvias e o raciocínio por trás delas.
- [docs/checklist-deploy.md](docs/checklist-deploy.md) — passo a passo da
  publicação.
- [backend/sql/README.md](backend/sql/README.md) — as migrations do banco.
- [CONTRIBUTING.md](CONTRIBUTING.md) e [SECURITY.md](SECURITY.md) — fluxo de
  trabalho da dupla e política de segurança.

## Pré-requisitos

- Node.js 22 (versão do CI — `nvm use` lê o `.nvmrc`; 20+ funciona) e npm 10+.
- Uma conta/projeto no [Supabase](https://supabase.com) (gratuito). Para
  rodar o sistema é preciso ter as chaves de um projeto Supabase — ou peça
  acesso ao projeto Supabase da dupla para quem já tem, ou crie um projeto
  Supabase próprio (gratuito) e rode as migrations de `backend/sql/` nele
  (ver seção [Migrations do banco](#migrations-do-banco) abaixo). Essa
  segunda opção é a recomendada para quem só precisa rodar/avaliar o
  projeto pontualmente.

## Clonar e instalar

```bash
git clone <url-do-repo>
cd ru-sistema
npm install    # instala as dependências de backend e frontend de uma vez (workspaces)
```

Monorepo com **npm workspaces** (`backend` e `frontend`) — um único
`node_modules`/`package-lock.json` na raiz. Não é preciso rodar
`npm install` dentro de `backend` ou `frontend` separadamente — o
`npm install` na raiz já resolve os dois workspaces.

## Configurar variáveis de ambiente

Cada app tem seu próprio `.env`, a partir do `.env.example` correspondente.

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Preencha `backend/.env` com as chaves do seu projeto Supabase (Project
Settings → API, no painel do Supabase):

```
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
PORT=3333
ALLOWED_ORIGINS=http://localhost:5173
```

`SUPABASE_SERVICE_ROLE_KEY` é secreta — só existe em `backend/.env`, que
está no `.gitignore` e nunca deve ser commitada. `ALLOWED_ORIGINS` controla
o CORS da API (lista separada por vírgula); em produção, trocar pela(s)
URL(s) real(is) do frontend implantado. `frontend/.env` só precisa de
`VITE_API_URL` (aponta para o backend; o padrão já é
`http://localhost:3333`, então em dev local geralmente nem precisa mudar).

## Backup do banco

Como o projeto está no plano gratuito do Supabase (sem backup automático da
plataforma), [`.github/workflows/backup-database.yml`](.github/workflows/backup-database.yml)
roda um `pg_dump` diário e guarda o resultado como artifact do GitHub
Actions. Para funcionar, precisa do secret **`SUPABASE_DB_URL`** cadastrado
em Settings → Secrets and variables → Actions do repositório (connection
string do **Session pooler** do Supabase — passo a passo em
[docs/checklist-deploy.md](docs/checklist-deploy.md), seção 4). Com o secret
**`BACKUP_PASSPHRASE`** cadastrado, o dump é criptografado (gpg, AES-256) —
guarde essa senha também fora do GitHub, porque sem ela o backup não
restaura. Raciocínio da escolha e passo a passo de restauração: ver
[docs/decisoes-tecnicas.md](docs/decisoes-tecnicas.md).

## Subir os dois servidores

Em desenvolvimento, a API (porta 3333) e o frontend (porta do Vite, padrão 5173) rodam em paralelo:

```bash
npm run dev
```

Isso roda `backend` e `frontend` juntos (via `concurrently`), cada um com
seu prefixo colorido no terminal. Para subir só um dos dois:

```bash
npm run dev -w backend
npm run dev -w frontend
```

O backend roda com `tsx watch` (reinicia sozinho a cada arquivo salvo) e o
frontend com o Vite.

## Migrations do banco

As tabelas (`profiles`, `menu_entries`, `questions`, `evaluations`…) não são criadas
automaticamente — antes do primeiro `npm run dev`, rode as migrations SQL
de [`backend/sql/`](backend/sql/) no **SQL Editor** do seu projeto Supabase,
**na ordem numérica dos arquivos** (`001_...`, `002_...`, `003_...`). Cada
arquivo é idempotente quando possível, mas ainda assim deve ser aplicado na
ordem. Detalhes de cada migration (o que cria, RF relacionado) e a
convenção para adicionar novas: ver [backend/sql/README.md](backend/sql/README.md).

## Primeiro admin (projeto Supabase novo)

Não existe cadastro público: as contas são convidadas por um admin, na aba
Usuários do painel. Num projeto Supabase novo ainda não há admin para
convidar ninguém, então o primeiro é criado à mão:

1. Supabase → Authentication → Users → **Add user** → **Create new user**:
   e-mail e senha, com "Auto Confirm User" marcado.
2. No SQL Editor (troque o nome e o e-mail):

   ```sql
   insert into public.profiles (id, name, role)
   select id, 'Seu nome', 'admin' from auth.users where email = 'voce@exemplo.com'
   on conflict (id) do update set role = 'admin';
   ```

3. Entrar na aba Admin com esse e-mail e senha. Daí em diante, as outras
   pessoas entram por convite (Usuários → Convidar pessoa). Para convidar
   endereços de fora da equipe do projeto no Supabase, configure um SMTP
   próprio — ver [docs/checklist-deploy.md](docs/checklist-deploy.md),
   seção 11.

## Estrutura de pastas

```
/backend  -> backend Express + TypeScript: rotas finas (routes/) que só ligam ao
             controller, que valida a request e chama o service com a regra de negócio
/frontend -> frontend React + Vite (PWA): uma pasta por tela em src/pages/
/docs     -> arquitetura, rastreabilidade de requisitos (RF01-RF16) e decisões técnicas
```

Dentro de `backend/`, a pasta [`sql/`](backend/sql/) guarda as migrations
SQL do Supabase, numeradas (ver seção acima).

## Testes

```bash
npm run test      # Vitest nos dois apps (backend, depois frontend)
```

- **Backend** (`*.test.ts` ao lado do código): validação de input, CSV,
  services com o Supabase mockado e testes de integração via supertest
  (`routes/authorization.test.ts`, `routes/rateLimit.test.ts`) que sobem o app
  Express de verdade e garantem que toda rota administrativa exige token
  válido + papel `admin`.
- **Frontend**: funções puras (`lib/`), o hook de notificações e componentes
  React (Testing Library + jsdom — cada arquivo de componente declara
  `// @vitest-environment jsdom` no topo; os demais rodam em Node, mais rápido).
  A API (`lib/api`) é sempre mockada: nenhum teste depende de rede, do
  Supabase ou de variáveis de ambiente.

## Lint e formatação

```bash
npm run lint      # ESLint nos dois apps
npm run format    # Prettier --write em todo o repo
```

Mesma config de ESLint (regras base) e Prettier (`.prettierrc.json` na raiz)
nos dois apps, para não ter estilo de código divergente entre quem mexe no
backend e quem mexe no frontend. Um `.editorconfig` na raiz cobre indentação
básica mesmo antes do lint rodar (funciona em qualquer editor com suporte a
EditorConfig, incluindo VS Code com a extensão).

## Build de produção

```bash
npm run build   # tsc no backend, tsc + vite build no frontend
```

## Contribuindo

Fluxo de branch → Pull Request → merge, convenção de branches e commits,
regras de migration e de segurança: ver [CONTRIBUTING.md](CONTRIBUTING.md).
Para reportar uma falha de segurança: [SECURITY.md](SECURITY.md).

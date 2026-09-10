# RU Sistema

Cardápio, pesquisa de satisfação e gestão do Restaurante Universitário — projeto
da disciplina de Engenharia de Software (UFSC). Dupla: Arthur (Kobetech) e
Arthur Janing.

Visão geral do projeto, stack e requisitos funcionais/não funcionais: ver
[CLAUDE.md](CLAUDE.md). Arquitetura, rastreabilidade de requisitos e decisões
técnicas: ver [docs/](docs/).

## Estrutura

```
/backend  -> backend Express + TypeScript (camadas: routes/controllers/services)
/frontend -> frontend React + Vite (PWA)
/docs     -> arquitetura, rastreabilidade de requisitos, decisões técnicas
/backend/sql -> migrations SQL do Supabase, numeradas
```

Monorepo com **npm workspaces** (`backend` e `frontend`) — um único
`node_modules`/`package-lock.json` na raiz, um `npm install` só.

## Pré-requisitos

- Node.js 20+ e npm 10+.
- Acesso ao projeto Supabase do RU Sistema (URL + chaves) — peça para quem já
  tem acesso se você não tiver.

## Clonar e instalar

```bash
git clone <url-do-repo>
cd ru-sistema
npm install    # instala as dependências de backend e frontend de uma vez (workspaces)
```

Não é preciso rodar `npm install` dentro de `backend` ou `frontend`
separadamente — o `npm install` na raiz já resolve os dois workspaces.

## Configurar variáveis de ambiente

Cada app tem seu próprio `.env`, a partir do `.env.example` correspondente.

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Preencha `backend/.env` com as chaves do Supabase:

```
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
PORT=3333
```

`SUPABASE_SERVICE_ROLE_KEY` é secreta — só existe em `backend/.env`, que
está no `.gitignore` e nunca deve ser commitada. `frontend/.env` só precisa de
`VITE_API_URL` (aponta para o backend; o padrão já é
`http://localhost:3333`, então em dev local geralmente nem precisa mudar).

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

## Trabalhando em dupla

### Branches

`tipo/rfXX-descricao-curta`, ex.:

- `feature/rf01-cadastro-cardapio`
- `feature/rf09-dashboard-gerencial`
- `fix/rf12-bug-login-anonimo`

Tipos: `feature`, `fix`, `chore`, `docs`. Uma branch por RF (ou por
sub-tarefa de um RF grande) evita que as duas mudanças concorrentes toquem os
mesmos arquivos ao mesmo tempo.

### Commits

Formato `tipo(escopo): descrição no imperativo`, em português, escopo
`api` ou `web`:

```
feat(api): adiciona rota de cadastro de cardápio
fix(web): corrige toggle de avaliação anônima
docs: atualiza rastreabilidade de requisitos
chore(api): configura eslint e prettier
```

Tipos: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`. Sempre que der,
citar o(s) RF(s) atendido(s) na descrição do commit ou do PR — facilita
montar a rastreabilidade pro relatório da disciplina (ver
[docs/requisitos-rastreabilidade.md](docs/requisitos-rastreabilidade.md)).

### Evitando conflito

- Backend: mexeu em `routes/`, mexa também no `controller`/`service`
  correspondente na mesma mudança — evita PR pela metade.
- Frontend: cada tela vive na sua própria pasta em `frontend/src/pages/` —
  trabalhar em telas diferentes já isola a maior parte dos conflitos.
- Antes de começar algo grande, um aviso rápido pra dupla ("vou mexer em
  X") evita retrabalho — mesmo com boa separação de pastas, dois PRs que
  tocam o mesmo arquivo ainda podem conflitar.

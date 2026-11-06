# Como contribuir

Fluxo de trabalho da dupla no RU Sistema. Para rodar o projeto, ver o
[README](README.md); para o porquê das decisões, ver
[docs/decisoes-tecnicas.md](docs/decisoes-tecnicas.md).

## Fluxo

1. Atualize a `main` (`git pull`) e crie uma branch (convenção abaixo).
2. Commits pequenos, um assunto por commit.
3. Antes de subir: `npm run lint` e `npm run test` na raiz.
4. Abra um Pull Request para a `main`. O template pede os RFs, como testar e
   um checklist; a outra pessoa da dupla é chamada para revisar
   automaticamente (`.github/CODEOWNERS`).
5. Merge só com o CI verde (lint, testes, build, auditoria de dependências e
   varredura de segredos). Use **merge commit** — o histórico da `main`
   guarda um `merge:` por entrega, o que ajuda a rastrear os RFs no relatório.
   A branch é apagada sozinha depois do merge.

A Vercel publica **toda** atualização da `main` em produção — não existe
etapa de aprovação depois do merge. Por isso o merge é o momento de conferir.

## Branches

`tipo/rfXX-descricao-curta`, ex.:

- `feature/rf01-cadastro-cardapio`
- `feature/rf09-dashboard-gerencial`
- `fix/rf12-bug-login-anonimo`

Tipos: `feature`, `fix`, `chore`, `docs`. Uma branch por RF (ou por
sub-tarefa de um RF grande) evita que as duas mudanças concorrentes toquem os
mesmos arquivos ao mesmo tempo.

## Commits

Formato `tipo(escopo): descrição no imperativo`, em português, escopo
`api`, `web`, `db` ou `ci`:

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

## Migrations do banco

- Numere depois da **última da `main`** (`git fetch` antes): duas branches
  criando a mesma `NNN_` já aconteceu.
- Registre em [backend/sql/README.md](backend/sql/README.md) e diga se roda
  **antes** do deploy (aditiva: coluna/tabela nova que o código vai ler) ou
  **depois** (destrutiva: `drop` do que o código parou de usar).
- Funções novas: revogue o `execute` de `anon`/`authenticated` (ver o README
  das migrations).

## Segurança

- Nunca commite `.env`, chaves do Supabase, senhas ou connection strings —
  nem em exemplo real. O CI roda o gitleaks em todo push e PR.
- Toda rota administrativa é protegida **no backend** (`requireAuth` +
  `requireAdmin`/`requirePermission`); esconder botão na tela não protege
  nada.
- Vulnerabilidade encontrada: siga o [SECURITY.md](SECURITY.md), não abra
  issue pública.

## Dependências

O Dependabot abre PRs semanais agrupados (produção, desenvolvimento e
GitHub Actions) e PRs de segurança na hora. Revise o changelog das majors,
espere o CI e faça o merge. Depois de mudar o `package-lock.json`, rode
`npm install` na sua cópia local.

## Evitando conflito

- Backend: mexeu em `routes/`, mexa também no `controller`/`service`
  correspondente na mesma mudança — evita PR pela metade.
- Frontend: cada tela vive na sua própria pasta em `frontend/src/pages/` —
  trabalhar em telas diferentes já isola a maior parte dos conflitos.
- Antes de começar algo grande, um aviso rápido pra dupla ("vou mexer em
  X") evita retrabalho — mesmo com boa separação de pastas, dois PRs que
  tocam o mesmo arquivo ainda podem conflitar.

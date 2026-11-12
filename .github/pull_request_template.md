## O que muda

<!-- Uma ou duas frases: o problema e como esta mudança resolve. -->

**RF(s):** <!-- ex.: RF01, RF13 — ou "nenhum" (infra, docs) -->

## Como testar

<!-- Passos para conferir na mão: rota/curl, tela, dados usados. -->

1.

## Checklist

- [ ] `npm run lint` e `npm run test` passam (o CI confere de novo)
- [ ] Rota administrativa nova está protegida no backend (`requireAuth` + `requireAdmin`/`requirePermission`), não só escondida na tela
- [ ] Migration nova em `backend/sql/` numerada depois da última da `main`, registrada no `backend/sql/README.md` e com a ordem de aplicação (antes ou depois do deploy) descrita
- [ ] Documentação atualizada quando muda comportamento (`docs/decisoes-tecnicas.md`, `docs/requisitos-rastreabilidade.md`, `README.md`)
- [ ] Nenhuma chave, senha ou dado pessoal no diff

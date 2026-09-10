# RU Sistema — Cardápio, Pesquisa de Satisfação e Gestão do Restaurante Universitário

Projeto da disciplina de Engenharia de Software (UFSC). Dupla: Arthur (Kobetech) e Arthur Janing.

## Visão geral

Plataforma web (com abordagem PWA para uso mobile) para divulgação do cardápio do RU,
coleta de avaliações de satisfação (almoço/jantar) e um painel administrativo com
dashboards e relatórios para apoiar a gestão do restaurante.

Já existe um protótipo de referência em `docs/prototipo/ru-sistema.jsx` — um único
componente React usando armazenamento chave-valor em memória. Ele define o comportamento
esperado das telas e a identidade visual do projeto. Este projeto real substitui o
armazenamento local por uma API HTTP de verdade com banco relacional.

## Stack

- **Frontend**: React + Vite + TypeScript, empacotado como PWA (`vite-plugin-pwa`).
- **Backend**: Node.js + Express + TypeScript. Fica entre o frontend e o Supabase —
  concentra regras de negócio e validações, e é o único lugar que usa a
  `SUPABASE_SERVICE_ROLE_KEY`. O frontend nunca fala direto com o Supabase.
- **Banco de dados + Auth**: Supabase (Postgres gerenciado + Supabase Auth para
  login/papéis). Acesso ao banco a partir do backend via Prisma (apontando para a
  connection string do Supabase) ou via `@supabase/supabase-js` com a service key.
- **Autenticação**: Supabase Auth, com papéis `admin` e `usuario` guardados numa
  tabela `profiles` (ligada ao `auth.users` do Supabase). O backend valida o token
  do Supabase em cada rota protegida antes de executar qualquer lógica.
- **Gráficos**: Recharts (mesma lib do protótipo).
- **Hospedagem sugerida**: backend em Railway/Render (SSL incluso); frontend na
  Vercel; banco + auth no Supabase.

> Importante: manter o backend Express como camada obrigatória — a Lista de
> Materiais da proposta pede um backend separado (Node.js/Django/Laravel), então
> o frontend nunca deve chamar o Supabase diretamente com a chave anônima para
> operações de escrita ou leitura de dados sensíveis.

## Estrutura do monorepo

```
/apps
  /web   -> frontend React (Vite)
  /api   -> backend Express + Prisma
/docs
  /prototipo -> protótipo de referência (não editar, só consultar)
README.md
CLAUDE.md
```

## Requisitos funcionais (RF) — escopo obrigatório

- RF01 Cadastro de Cardápio
- RF02 Atualização de Cardápio
- RF03 Consulta de Cardápio
- RF04 Consulta por Data
- RF05 Pesquisa de Satisfação
- RF06 Avaliação do Almoço
- RF07 Avaliação do Jantar
- RF08 Comentários dos Usuários
- RF09 Dashboard Gerencial
- RF10 Relatórios
- RF11 Gráficos Estatísticos
- RF12 Gerenciamento de Usuários (login real com papéis admin/usuário, não senha fixa)
- RF13 Exportação de Dados (CSV, pelo menos)
- RF14 Pesquisa Anônima
- RF15 Notificações (in-app é aceitável para o MVP; documentar limitação de push real)
- RF16 Histórico

## Requisitos não funcionais (RNF)

Usabilidade, Responsividade (mobile-first), Disponibilidade, Segurança (rotas admin
protegidas no backend, nunca só escondidas no frontend), Desempenho, Escalabilidade,
Integridade dos Dados, Confiabilidade, Manutenibilidade, Compatibilidade (navegadores
modernos + mobile).

## Modelo de dados (ponto de partida — ajustar durante a modelagem)

```
auth.users  { id, email, ... }  -- gerenciado pelo Supabase Auth, não recriar
Profile     { id (= auth.users.id), name, role: 'admin' | 'usuario', createdAt }
MenuEntry   { id, date, meal: 'almoco' | 'jantar', mainDish, sides, dessert,
              nutritionInfo?, createdById (-> Profile.id), updatedAt }
Review      { id, date, meal, rating (1-5), comment?, anonymous: boolean,
              userId? (nulo se anônimo, -> Profile.id), createdAt }
```

## Identidade visual (herdada do protótipo)

- Paleta: papel `#EDE8D8`, painel `#F8F5EA`, tinta `#23241E`, aço `#C9CCC0`,
  carvão `#22241F`, mostarda `#D9A62E` (accent), verde `#3F6B4A`, vermelho `#B5432F`.
- Tipografia: display em Oswald (condensada, remete a quadro de cardápio de
  refeitório), corpo em Work Sans.
- Linguagem visual: painéis quase retos (sem cantos muito arredondados), bordas
  finas, sem o kit genérico de cards com sombra suave.

## Convenções de trabalho para o Claude Code

- Trabalhar de forma incremental: um recurso por vez, com commits pequenos e
  descritivos (em português, no imperativo: "adiciona rota de cadastro de cardápio").
- Sempre subir o backend com as rotas testáveis via curl/Postman antes de integrar
  ao frontend.
- Proteger toda rota administrativa no backend com middleware de autenticação —
  nunca confiar apenas em esconder botões no frontend.
- Ao gerar UI, seguir a paleta e tipografia definidas acima em vez de usar defaults
  genéricos de componente.
- Deixar claro nos commits/PRs qual(is) RF(s) cada mudança atende, para facilitar
  a rastreabilidade no relatório do trabalho.
- Nunca commitar chaves do Supabase. `SUPABASE_URL` e `SUPABASE_ANON_KEY` ficam em
  `.env` no frontend (se necessário); `SUPABASE_SERVICE_ROLE_KEY` e a connection
  string do banco ficam só em `apps/api/.env`, que deve estar no `.gitignore`.

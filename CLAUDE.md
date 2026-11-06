# RU Sistema — Cardápio, Pesquisa de Satisfação e Gestão do Restaurante Universitário

Projeto da disciplina DEC0013 – Projeto Integrador I, do curso de Engenharia de
Computação da UFSC Campus Araranguá, em parceria com a CIAE do campus. Dupla:
Arthur (Kobetech) e Arthur Janing.

## Visão geral

> O canal público é **"Avaliar / Denunciar"**: a avaliação da refeição termina
> com um campo de comentário ou denúncia, que aceita até 3 fotos (câmera ou
> galeria, em celular, tablet ou computador).

Plataforma web (com abordagem PWA para uso mobile) para divulgação do cardápio do RU,
coleta de avaliações de satisfação (café da manhã/almoço/jantar) e um painel administrativo com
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
- **Hospedagem**: backend e frontend na Vercel (zero-config Express desde
  ago/2026 — ver [docs/decisoes-tecnicas.md](docs/decisoes-tecnicas.md));
  banco + auth no Supabase.

> Importante: manter o backend Express como camada obrigatória — a Lista de
> Materiais da proposta pede um backend separado (Node.js/Django/Laravel), então
> o frontend nunca deve chamar o Supabase diretamente com a chave anônima para
> operações de escrita ou leitura de dados sensíveis.

## Estrutura do monorepo

Monorepo com npm workspaces (`backend` + `frontend`) — um `package.json` na
raiz, um único `node_modules`/`package-lock.json`, `npm install` uma vez só
(ver README.md para o passo a passo completo).

```
/backend                  -> backend Express + TypeScript, em camadas:
  /src
    /routes             -> só define o endpoint e liga ao controller, sem lógica
    /controllers        -> request/response, validação de input, chama o service
    /services           -> regra de negócio pura + chamadas ao Supabase
    /middleware          -> auth (valida token Supabase, carrega papel do usuário)
    /lib                -> clientes externos (cliente Supabase)
    /types              -> tipos compartilhados (Menu, Evaluation, Profile)
    /utils              -> validação de input, CSV, erro de serviço padronizado
  /sql                  -> migrations SQL numeradas (ver sql/README.md pra ordem)
/frontend                 -> frontend React + Vite (PWA)
  /src
    /pages              -> uma pasta por tela (Cardapio, Avaliar, Admin)
    /components         -> componentes reutilizáveis (NavBar, ChoiceGroup, MealIcon)
    /hooks              -> hooks customizados (useAuth)
    /lib                -> cliente HTTP pra API (api.ts) e utilidades (dates.ts)
    /types              -> tipos compartilhados com o backend (mesma forma dos dados)
    /styles             -> theme.ts (tokens de cor/tipografia espelhando index.css)
/docs
  arquitetura.md               -> diagrama frontend -> backend -> Supabase e o porquê
  requisitos-rastreabilidade.md -> RF01-RF16 -> endpoint/tela
  decisoes-tecnicas.md          -> decisões não óbvias e o raciocínio por trás delas
  /prototipo -> protótipo de referência (não editar, só consultar)
README.md
CLAUDE.md
```

Ver [docs/arquitetura.md](docs/arquitetura.md) para o detalhamento de cada
camada e o porquê da separação.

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
- RF15 Notificações (admin envia avisos: central in-app para todos + Web Push
  opcional nos aparelhos que ativarem — ver decisoes-tecnicas.md)
- RF16 Histórico

## Requisitos não funcionais (RNF)

Usabilidade, Responsividade (mobile-first), Disponibilidade, Segurança (rotas admin
protegidas no backend, nunca só escondidas no frontend), Desempenho, Escalabilidade,
Integridade dos Dados, Confiabilidade, Manutenibilidade, Compatibilidade (navegadores
modernos + mobile).

## Modelo de dados (ponto de partida — ajustar durante a modelagem)

```
auth.users  { id, email, ... }  -- gerenciado pelo Supabase Auth, não recriar
Profile     { id (= auth.users.id), name, role: 'admin' | 'nutricionista' | 'usuario',
              permissions text[] (abas liberadas p/ nutricionista),
              isSuperAdmin (só por SQL; vê a aba Logs), createdAt }
MenuEntry   { id, date, meal: 'cafe' | 'almoco' | 'jantar', mainDish, sides, dessert,
              nutritionInfo? (jsonb), createdById (-> Profile.id), updatedAt }
AnswerType  { id, code (estável), name, position }   -- tipo de resposta (escala),
              editável no admin: Ótimo…Péssimo, Sim/Não, Nota 1–5, Concordância...
AnswerOption { id, answerTypeId, value (código), label, score (nota p/ médias),
              negative (indica problema → abre motivos), position, active }
QuestionIndicator { id, name (único, sem diferenciar maiúsculas), position, active }
              -- lista de indicadores gerenciada na aba Perguntas (sql/028)
Question    { id, code (estável), indicatorId (-> QuestionIndicator), dimension
              (nome do indicador, copiado por gatilho), prompt, answerTypeId,
              required, position, active }   -- editável no admin, inclusive o tipo
QuestionReason { id, questionId, label, position, active }
Evaluation  { id, mealDate, meal, comment?, commentKind?: 'comentario' | 'denuncia',
              dedupeKey (HMAC, sem identidade), createdAt }
              -- createdAt = quando respondeu; mealDate+meal = o que avaliou
EvaluationAttachment { id, evaluationId, storagePath, contentType, sizeBytes }
              -- até 3 fotos, bucket PRIVADO evaluation-attachments (URL assinada p/ admin)
EvaluationAnswer { id, evaluationId, questionId, optionId (-> AnswerOption, a opção
              que valia quando respondeu), detail?, reasonIds[] }
              -- motivo obrigatório em resposta negativa
AppSettings { key, value }   -- ex.: janela_retroativa_dias
Notification { id, title, body, priority: 'normal' | 'importante',
              action?: 'cardapio' | 'avaliar', expiresAt?, createdById,
              createdAt, pushSent, pushFailed }   -- aviso enviado pelo admin
PushSubscription { id, endpoint (único), p256dh, auth }
              -- aparelho inscrito p/ push, sem identidade (RF14)
AdminAuditLog { id, actorId, actorName, action, targetId?, details (jsonb), createdAt }
              -- toda ação feita no painel (middleware audit() nas rotas);
              lida só pelo super admin (GET /audit-log)
```

## Identidade visual (herdada do protótipo + camada institucional UFSC)

- Paleta base (herdada do protótipo, personalidade do RU): papel `#EDE8D8`,
  painel `#F8F5EA`, tinta `#23241E`, aço `#C9CCC0`, carvão `#22241F`, mostarda
  `#D9A62E` (badges, destaques, almoço), verde `#3F6B4A` (jantar/sucesso),
  vermelho `#B5432F` (erro), marrom café `#7A4A2A` (café da manhã).
- Camada institucional (adicionada no redesign "premium" — ver
  [decisoes-tecnicas.md](docs/decisoes-tecnicas.md#camada-institucional-ufsc-azul-oficial-sobre-a-paleta-do-protótipo)):
  azul UFSC `#004F80` como cor de "chrome" oficial — cabeçalho, barra de
  identificação institucional, ações primárias, navegação ativa, foco. Valor
  extraído do CSS público de `identidade.ufsc.br`/`ru.ufsc.br` (mesmo tema
  WordPress institucional nos dois domínios), não do manual de marca em PDF
  (não foi possível extrair o Pantone/CMYK exato de lá) — se alguém tiver
  acesso ao manual oficial, vale conferir e ajustar `--color-ufsc-blue` em
  `frontend/src/index.css` se o valor exato divergir.
- Regra de uso: mostarda/verde/vermelho/marrom café continuam como a "personalidade" do
  RU (badges de refeição, sucesso/erro); azul é reservado para
  elementos que comunicam autoridade institucional (cabeçalho, botão
  primário, item de navegação ativo, aba ativa, foco de teclado). Não
  misturar os dois papéis.
- O sistema é para o RU do **Campus Araranguá** (unidade Jardim das
  Avenidas), a pedido da CIAE do campus. Rodapé institucional (`Footer.tsx`)
  cita que o RU é serviço da Pró-Reitoria de Permanência e Assuntos
  Estudantis (PRAE), acompanhado pela Coordenadoria de Serviços Integrados de
  Apoio ao Estudante (CIAE), e o endereço Rod. Gov. Jorge Lacerda, 3201,
  Jardim das Avenidas, Araranguá/SC, CEP 88906-072 — dados públicos
  verificados em ara.ufsc.br, não inventados. O RU de Araranguá abre todos
  os dias (inclusive fim de semana e feriado), então o cardápio mostra a
  semana de segunda a domingo.
  Inclui também um aviso discreto de que é um protótipo acadêmico, não um
  canal oficial de comunicação da UFSC — importante manter esse aviso: a
  identidade visual ficou próxima da oficial, então a transparência sobre a
  natureza do projeto evita confundir usuário real do RU.
- Tipografia: display em Oswald (condensada, remete a quadro de cardápio de
  refeitório), corpo em Work Sans. Não encontramos exigência de fonte
  institucional específica no material público da UFSC, então mantivemos.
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
  string do banco ficam só em `backend/.env`, que deve estar no `.gitignore`.
- Rodar `npm run lint` e `npm run format` (raiz) antes de commitar — ESLint e
  Prettier já configurados nos dois apps com a mesma config base.
- Convenção de branches e commits documentada no CONTRIBUTING.md raiz
  (`feature/rf01-...`, `fix(api): ...`) — seguir para manter a dupla sem
  conflitos e o histórico rastreável por RF.

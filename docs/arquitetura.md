# Arquitetura

## Visão geral

```mermaid
flowchart LR
    subgraph Cliente
        FE["Frontend<br/>React + Vite (PWA)<br/>frontend/"]
    end

    subgraph Servidor
        API["Backend<br/>Node.js + Express + TypeScript<br/>backend/"]
    end

    subgraph Supabase
        AUTH["Supabase Auth<br/>(login, papéis admin/usuario)"]
        DB[("Postgres<br/>profiles, menu_entries,<br/>questions, evaluations")]
    end

    FE -- "fetch JSON<br/>(lib/api.ts)" --> API
    API -- "valida token,<br/>aplica regras de negócio" --> AUTH
    API -- "service role key<br/>(ignora RLS)" --> DB
    AUTH -.->|linkado a| DB
```

O frontend **nunca** fala direto com o Supabase para ler ou escrever dados —
toda requisição passa pelo backend Express. O backend é o único componente
que conhece a `SUPABASE_SERVICE_ROLE_KEY`.

## Por que existe uma camada de backend entre o frontend e o Supabase?

Dado que o Supabase já oferece banco + Auth prontos, seria tecnicamente
possível o frontend falar direto com ele usando a chave anônima e Row Level
Security (RLS) para controlar acesso. Decidimos **não** fazer isso, por três
motivos:

1. **Requisito da disciplina.** A Lista de Materiais da proposta pede um
   backend separado (Node.js/Django/Laravel). Um frontend que só chama o
   Supabase diretamente não atende esse requisito, mesmo funcionando.

2. **Regra de negócio centralizada e testável.** Regras como "cardápio é
   upsert por `(date, meal)`", "resposta Ruim/Péssimo exige motivo",
   "só dá para avaliar refeições dos últimos N dias" ficam em um único lugar
   (`backend/src/services`), versionadas e testáveis com `curl`/Postman,
   em vez de espalhadas em RLS policies (SQL, mais difícil de ler e testar)
   ou duplicadas em múltiplos componentes do frontend.

3. **Superfície de ataque menor e mais previsível.** Com o backend no meio,
   o Supabase só recebe tráfego de um único cliente confiável (o backend,
   com a service role key), nunca diretamente do navegador do usuário final.
   Isso reduz o que precisa ser auditado/protegido: uma API HTTP com rotas
   conhecidas, em vez de qualquer query arbitrária que a chave anônima
   consiga expressar contra o Postgres.

O custo dessa decisão é ter mais uma camada para manter (e um serviço a mais
para hospedar). Ver também
[decisoes-tecnicas.md](decisoes-tecnicas.md#supabase--express-em-vez-de-só-supabase)
para o raciocínio completo, incluindo por que RLS continua ligado no banco
mesmo assim.

## Camadas do backend (`backend/`)

```
routes/       define o endpoint e liga ao controller — sem lógica
controllers/  request/response, validação de input, chama o service
services/     regra de negócio pura + chamadas ao Supabase
middleware/   auth (valida token Supabase, carrega papel do usuário)
lib/          clientes externos (cliente Supabase)
types/        tipos compartilhados (Menu, Evaluation, Profile)
utils/        validação de input e helpers (CSV, erro de serviço)
```

Uma requisição de escrita (ex.: `POST /menu`) atravessa:
`routes/menu.ts` → `middleware/auth.ts` (`requireAuth`, `requireAdmin`) →
`controllers/menu.controller.ts` (valida o body) →
`services/menu.service.ts` (faz o upsert no Supabase) → resposta JSON.

## Frontend (`frontend/`)

```
pages/        uma pasta por tela (Cardapio, Avaliar, Admin)
components/   componentes reutilizáveis (NavBar, ChoiceGroup, MealIcon)
hooks/        hooks customizados (useAuth)
lib/          cliente HTTP para a API (api.ts) e utilidades (dates.ts)
types/        tipos compartilhados com o backend (mesma forma dos dados)
styles/       tokens de design em JS/TS (theme.ts) — a fonte principal dos
              tokens é o CSS (index.css :root); theme.ts espelha os mesmos
              valores para os poucos lugares que precisam ler cor em JS
              (ex.: props do Recharts, que não aceitam var(--...))
```

O `lib/api.ts` é um wrapper fino sobre `fetch` que injeta o header
`Authorization: Bearer <token>` quando disponível e centraliza o
tratamento de erro (`ApiError`). Nenhuma tela chama `fetch` diretamente.

# RU Sistema — frontend

Aplicação React + Vite + TypeScript do RU Sistema, empacotada como PWA
(`vite-plugin-pwa`) para ser instalada no celular. Ela só conversa com a API
Express de [`../backend`](../backend) — nunca direto com o Supabase.

Instalação, variáveis de ambiente e visão geral do projeto: ver o
[README da raiz](../README.md).

## Comandos

Rodados a partir da raiz do monorepo:

```bash
npm run dev -w frontend              # Vite em http://localhost:5173
npm run test -w frontend             # Vitest
npm run lint -w frontend             # ESLint
npm run build -w frontend            # tsc -b + vite build (gera o service worker)
npm run generate:icons -w frontend   # recria os PNGs do PWA a partir de public/icons/icon.svg
```

A única variável de ambiente é `VITE_API_URL` (ver
[`.env.example`](.env.example)); sem ela, o app usa `http://localhost:3333`.

## Estrutura

```
src/
  pages/        uma pasta por tela
    Cardapio/     cardápio da semana e consulta por data (RF03, RF04)
    Avaliar/      avaliação da refeição, comentário ou denúncia (RF05–RF08, RF14)
    Recarga/      atalho para a recarga do cartão no sistema da UFSC
    Admin/        painel: cardápio, perguntas, dashboard, relatórios, usuários, avisos
  components/   componentes reutilizáveis (NavBar, Dialog, ChoiceGroup, MealIcon…)
  hooks/        hooks customizados (useAuth, useNotifications, useInstallPrompt…)
  lib/          cliente HTTP da API (api.ts) e funções puras (datas, imagens, push…)
  types/        tipos dos dados, com a mesma forma dos do backend
  styles/       theme.ts, com os tokens de cor e tipografia espelhando index.css
public/
  push-sw.js    tratadores de Web Push somados ao service worker do Workbox (RF15)
  icons/        ícones do PWA
```

## Testes

Os arquivos `*.test.ts(x)` ficam ao lado do código. Os testes de componente
declaram `// @vitest-environment jsdom` no topo; os demais rodam em Node. A
API (`lib/api`) é sempre mockada, então nenhum teste depende de rede.

## Publicação

O deploy é feito pela Vercel a cada push na `main`.
[`vercel.json`](vercel.json) define os cabeçalhos de segurança (Content
Security Policy, `X-Frame-Options` e afins) — ao trocar a URL do backend ou
do Supabase, atualize também o `connect-src` e o `img-src` de lá.

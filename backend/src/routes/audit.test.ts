import type { Router } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { answerTypesRouter } from './answer-types';
import { auditLogRouter } from './audit-log';
import { authRouter } from './auth';
import { evaluationsRouter } from './evaluations';
import { menuRouter } from './menu';
import { notificationsRouter } from './notifications';
import { productionRouter } from './production';
import { commentThemesRouter } from './comment-themes';
import { dishesRouter } from './dishes';
import { questionsRouter } from './questions';

// só a estrutura das rotas importa aqui; nada chega ao banco
vi.mock('../lib/supabase', () => ({ supabase: {}, createUserAuthClient: () => ({}) }));

// RNF Segurança — o log do super admin só vale se pegar TODA ação do
// painel. Este teste percorre as rotas de cada router e falha se aparecer
// uma rota de escrita sem o middleware audit() (middleware/audit.ts) que
// não esteja na lista de exceções abaixo, com o motivo. Rota nova de
// escrita no painel = audit('...') na rota, não uma linha aqui.

const routers: Record<string, Router> = {
  '/auth': authRouter,
  '/menu': menuRouter,
  '/evaluations': evaluationsRouter,
  '/questions': questionsRouter,
  '/answer-types': answerTypesRouter,
  '/notifications': notificationsRouter,
  '/audit-log': auditLogRouter,
  '/production': productionRouter,
  '/comment-themes': commentThemesRouter,
  '/dishes': dishesRouter,
};

const NOT_AUDITED: Record<string, string> = {
  // públicas ou de sessão: não são ações no painel
  'post /auth/login': 'login',
  'post /auth/refresh': 'renovação de sessão',
  'post /auth/logout': 'sessão',
  'post /auth/forgot-password': 'pública',
  'post /auth/reset-password': 'pública (link do e-mail)',
  'post /auth/change-password': 'senha da própria conta',
  'post /evaluations': 'avaliação anônima (RF14)',
  'post /evaluations/attachments/cleanup': 'tarefa agendada, sem pessoa',
  'post /notifications/push/subscriptions': 'aparelho anônimo (RF14)',
  'delete /notifications/push/subscriptions': 'aparelho anônimo (RF14)',
  // gravadas por auth.service.ts (recordAudit), com detalhes próprios
  'post /auth/users/invite': 'auth.service: convite_enviado',
  'delete /auth/users/:id/invite': 'auth.service: convite_cancelado',
  'patch /auth/users/:id/role': 'auth.service: papel_alterado',
  'patch /auth/users/:id/permissions': 'auth.service: abas_alteradas',
};

// leituras que também entram no log (tiram dados do sistema)
const AUDITED_READS = ['get /evaluations/export'];

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
}

function routesOf() {
  return Object.entries(routers).flatMap(([prefix, router]) =>
    (router.stack as RouteLayer[])
      .filter((layer) => layer.route)
      .flatMap((layer) =>
        Object.keys(layer.route!.methods).map((method) => ({
          key: `${method} ${prefix}${layer.route!.path === '/' ? '' : layer.route!.path}`,
          method,
          audited: layer.route!.stack.some(
            (h) => typeof (h.handle as { auditAction?: unknown }).auditAction === 'string'
          ),
        }))
      )
  );
}

describe('log do painel cobre toda escrita', () => {
  const routes = routesOf();
  const writes = routes.filter((r) => r.method !== 'get');

  it('encontra as rotas (o teste não está olhando para o vazio)', () => {
    expect(writes.length).toBeGreaterThan(20);
  });

  it.each(writes.filter((r) => !(r.key in NOT_AUDITED)))('$key tem audit()', (route) => {
    expect(route.audited).toBe(true);
  });

  it.each(AUDITED_READS)('%s tem audit()', (key) => {
    expect(routes.find((r) => r.key === key)?.audited).toBe(true);
  });

  it('as exceções existem de verdade e não têm audit() (senão gravariam duas vezes)', () => {
    for (const key of Object.keys(NOT_AUDITED)) {
      const route = routes.find((r) => r.key === key);
      expect(route, key).toBeDefined();
      expect(route!.audited, key).toBe(false);
    }
  });
});

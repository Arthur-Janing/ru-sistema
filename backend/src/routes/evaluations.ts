import { Router } from 'express';
import * as evaluationsController from '../controllers/evaluations.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { requireCleanupSecret } from '../middleware/internalAuth';
import { evaluationsLimiter } from '../middleware/rateLimit';

export const evaluationsRouter = Router();

// Públicas: o formulário e o envio (RF14 — avaliação anônima, sem login).
// evaluationsLimiter porque o envio é aberto: sem limite, um script poderia
// encher o painel de avaliações falsas (ver middleware/rateLimit.ts).
evaluationsRouter.get('/form', evaluationsController.form);
evaluationsRouter.post('/', evaluationsLimiter, evaluationsController.create);

// Admin: histórico, relatório e exportação (RF09/RF10/RF11/RF13/RF16).
evaluationsRouter.get('/', requireAuth, requireAdmin, evaluationsController.list);
evaluationsRouter.get('/report', requireAuth, requireAdmin, evaluationsController.report);
evaluationsRouter.get('/export', requireAuth, requireAdmin, evaluationsController.exportCsv);
// RF08 — resposta à denúncia: situação (recebida/em apuração/resolvida) e
// anotação do que foi feito. Só admin.
evaluationsRouter.patch(
  '/:id/treatment',
  requireAuth,
  requireAdmin,
  evaluationsController.updateTreatment
);

// RF08/LGPD — limpeza diária das fotos com mais de 90 dias. Chamada pelo
// workflow .github/workflows/cleanup-attachments.yml, com segredo
// compartilhado (não é uma pessoa logada, não tem token de usuário).
evaluationsRouter.post(
  '/attachments/cleanup',
  requireCleanupSecret,
  evaluationsController.cleanupAttachments
);

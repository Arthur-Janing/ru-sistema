import { Router } from 'express';
import * as evaluationsController from '../controllers/evaluations.controller';
import { requireAuth, requirePermission } from '../middleware/auth';
import { audit } from '../middleware/audit';
import { requireCleanupSecret } from '../middleware/internalAuth';
import { evaluationsLimiter, trackLimiter } from '../middleware/rateLimit';

export const evaluationsRouter = Router();

// Públicas: o formulário e o envio (RF14 — avaliação anônima, sem login).
// evaluationsLimiter porque o envio é aberto: sem limite, um script poderia
// encher o painel de avaliações falsas (ver middleware/rateLimit.ts).
evaluationsRouter.get('/form', evaluationsController.form);
evaluationsRouter.post('/', evaluationsLimiter, evaluationsController.create);
// RF08/RF14 — quem denunciou acompanha pelo código (sem login), e o mural
// "você falou, nós fizemos" com as respostas que o painel publicou.
evaluationsRouter.get('/track/:code', trackLimiter, evaluationsController.track);
evaluationsRouter.get('/improvements', evaluationsController.improvements);

// Painel: histórico, relatório e exportação (RF09/RF10/RF11/RF13/RF16). Cada
// rota exige a aba que a usa (admin tem todas; nutricionista, as liberadas —
// RF12). A lista e o CSV servem tanto ao Histórico quanto às Denúncias.
evaluationsRouter.get(
  '/',
  requireAuth,
  requirePermission('historico', 'denuncias'),
  evaluationsController.list
);
evaluationsRouter.get(
  '/report',
  requireAuth,
  requirePermission('dashboard'),
  evaluationsController.report
);
evaluationsRouter.get(
  '/export',
  requireAuth,
  requirePermission('historico', 'denuncias'),
  audit('avaliacoes_exportadas'),
  evaluationsController.exportCsv
);
// RF08 — gestão da denúncia: situação (recebida/em apuração/resolvida),
// prioridade, categoria, responsável e anotação do que foi feito, com a
// linha do tempo de cada mudança. Só quem tem a aba Denúncias.
evaluationsRouter.patch(
  '/:id/treatment',
  requireAuth,
  requirePermission('denuncias'),
  audit('denuncia_tratada'),
  evaluationsController.updateTreatment
);
// RF08 — resposta para quem denunciou e publicação no mural
evaluationsRouter.patch(
  '/:id/public-response',
  requireAuth,
  requirePermission('denuncias'),
  audit('denuncia_resposta_publica'),
  evaluationsController.updatePublicResponse
);
evaluationsRouter.get(
  '/:id/report-events',
  requireAuth,
  requirePermission('denuncias'),
  evaluationsController.reportEvents
);

// RF08/LGPD — limpeza diária das fotos com mais de 90 dias. Chamada pelo
// workflow .github/workflows/cleanup-attachments.yml, com segredo
// compartilhado (não é uma pessoa logada, não tem token de usuário).
evaluationsRouter.post(
  '/attachments/cleanup',
  requireCleanupSecret,
  evaluationsController.cleanupAttachments
);

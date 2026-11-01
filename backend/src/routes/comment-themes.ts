import { Router } from 'express';
import * as themesController from '../controllers/comment-themes.controller';
import { audit } from '../middleware/audit';
import { requireAuth, requirePermission } from '../middleware/auth';

export const commentThemesRouter = Router();

// RF08/RF09 — temas dos comentários (sql/027). O relatório é do Dashboard;
// os temas e as palavras-chave se editam na aba Perguntas (configuração da
// avaliação).
commentThemesRouter.use(requireAuth);

commentThemesRouter.get('/report', requirePermission('dashboard'), themesController.report);
commentThemesRouter.get('/', requirePermission('dashboard', 'perguntas'), themesController.list);
commentThemesRouter.post(
  '/',
  requirePermission('perguntas'),
  audit('tema_criado'),
  themesController.create
);
commentThemesRouter.patch(
  '/:id',
  requirePermission('perguntas'),
  audit('tema_alterado'),
  themesController.update
);

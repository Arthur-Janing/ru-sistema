import { Router } from 'express';
import * as reviewsController from '../controllers/reviews.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { reviewsLimiter } from '../middleware/rateLimit';

export const reviewsRouter = Router();

// reviewsLimiter — POST /reviews é pública (RF14 aceita envio anônimo, sem
// login), então sem limite de taxa um script poderia spammar avaliações
// falsas e contaminar o dashboard (RF09/RF11). Ver middleware/rateLimit.ts.
reviewsRouter.post('/', reviewsLimiter, reviewsController.create);
reviewsRouter.get('/', requireAuth, requireAdmin, reviewsController.list);
reviewsRouter.get('/summary', requireAuth, requireAdmin, reviewsController.summary);
reviewsRouter.get('/export', requireAuth, requireAdmin, reviewsController.exportCsv);

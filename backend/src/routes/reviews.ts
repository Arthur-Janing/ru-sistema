import { Router } from 'express';
import * as reviewsController from '../controllers/reviews.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';

export const reviewsRouter = Router();

reviewsRouter.post('/', reviewsController.create);
reviewsRouter.get('/', requireAuth, requireAdmin, reviewsController.list);
reviewsRouter.get('/summary', requireAuth, requireAdmin, reviewsController.summary);
reviewsRouter.get('/export', requireAuth, requireAdmin, reviewsController.exportCsv);

import { Router } from 'express';
import * as menuController from '../controllers/menu.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';

export const menuRouter = Router();

menuRouter.post('/', requireAuth, requireAdmin, menuController.create);
menuRouter.get('/', menuController.list);
menuRouter.get('/latest', menuController.latest);
menuRouter.delete('/:id', requireAuth, requireAdmin, menuController.remove);

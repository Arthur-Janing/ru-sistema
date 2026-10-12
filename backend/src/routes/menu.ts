import { Router } from 'express';
import * as menuController from '../controllers/menu.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';

export const menuRouter = Router();

menuRouter.post('/', requireAuth, requireAdmin, menuController.create);
// RF01/RF02 — várias refeições de uma vez (semana inteira no painel)
menuRouter.post('/bulk', requireAuth, requireAdmin, menuController.createMany);
menuRouter.get('/', menuController.list);
menuRouter.get('/latest', menuController.latest);
menuRouter.delete('/:id', requireAuth, requireAdmin, menuController.remove);

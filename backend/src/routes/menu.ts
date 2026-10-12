import { Router } from 'express';
import * as menuController from '../controllers/menu.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';

export const menuRouter = Router();

menuRouter.post('/', requireAuth, requireAdmin, menuController.create);
// RF01/RF02 — várias refeições de uma vez (semana inteira no painel)
menuRouter.post('/bulk', requireAuth, requireAdmin, menuController.createMany);
menuRouter.get('/', menuController.list);
menuRouter.get('/latest', menuController.latest);
// RF03 — itens fixos, nutricionista responsável e aviso: públicos (aparecem
// no cardápio); só admin altera.
menuRouter.get('/settings', menuController.getSettings);
menuRouter.put('/settings', requireAuth, requireAdmin, menuController.updateSettings);
menuRouter.delete('/:id', requireAuth, requireAdmin, menuController.remove);

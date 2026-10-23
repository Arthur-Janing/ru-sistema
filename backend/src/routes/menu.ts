import { Router } from 'express';
import * as menuController from '../controllers/menu.controller';
import { requireAuth, requirePermission } from '../middleware/auth';

export const menuRouter = Router();

// Escrita do cardápio: aba Cardápio (admin ou nutricionista liberada, RF12).
const canEditMenu = [requireAuth, requirePermission('cardapio')];

menuRouter.post('/', ...canEditMenu, menuController.create);
// RF01/RF02 — várias refeições de uma vez (semana inteira no painel)
menuRouter.post('/bulk', ...canEditMenu, menuController.createMany);
menuRouter.get('/', menuController.list);
menuRouter.get('/latest', menuController.latest);
// RF03 — itens fixos, nutricionista responsável e aviso: públicos (aparecem
// no cardápio); só quem tem a aba Cardápio altera.
menuRouter.get('/settings', menuController.getSettings);
menuRouter.put('/settings', ...canEditMenu, menuController.updateSettings);
menuRouter.delete('/:id', ...canEditMenu, menuController.remove);

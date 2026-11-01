import { Router } from 'express';
import * as menuController from '../controllers/menu.controller';
import { requireAuth, requirePermission } from '../middleware/auth';
import { audit } from '../middleware/audit';

export const menuRouter = Router();

// Escrita do cardápio: aba Cardápio (admin ou nutricionista liberada, RF12).
const canEditMenu = [requireAuth, requirePermission('cardapio')];

menuRouter.post('/', ...canEditMenu, audit('cardapio_salvo'), menuController.create);
// RF01/RF02 — várias refeições de uma vez (semana inteira no painel)
menuRouter.post('/bulk', ...canEditMenu, audit('cardapio_lote_salvo'), menuController.createMany);
menuRouter.get('/', menuController.list);
menuRouter.get('/latest', menuController.latest);
// RF03 — itens fixos, nutricionista responsável e aviso: públicos (aparecem
// no cardápio); só quem tem a aba Cardápio altera.
menuRouter.get('/settings', menuController.getSettings);
menuRouter.put(
  '/settings',
  ...canEditMenu,
  audit('cardapio_config_alterada'),
  menuController.updateSettings
);
menuRouter.delete('/:id', ...canEditMenu, audit('cardapio_removido'), menuController.remove);

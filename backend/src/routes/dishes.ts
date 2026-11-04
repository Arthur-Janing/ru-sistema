import { Router } from 'express';
import * as dishesController from '../controllers/dishes.controller';
import { audit } from '../middleware/audit';
import { requireAuth, requirePermission } from '../middleware/auth';

export const dishesRouter = Router();

// RF01/RF02 — catálogo de pratos (sql/029). Só serve a quem preenche o
// cardápio: aba Cardápio (admin ou nutricionista liberada, RF12). O
// cardápio público continua lendo o texto gravado em menu_entries.
dishesRouter.use(requireAuth, requirePermission('cardapio'));

dishesRouter.get('/', dishesController.list);
dishesRouter.post('/', audit('prato_criado'), dishesController.create);
dishesRouter.patch('/:id', audit('prato_alterado'), dishesController.update);

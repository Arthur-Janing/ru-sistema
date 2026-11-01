import { Router } from 'express';
import * as productionController from '../controllers/production.controller';
import { audit } from '../middleware/audit';
import { requireAuth, requirePermission } from '../middleware/auth';

export const productionRouter = Router();

// RF09–RF11 — refeições servidas e resto-ingesta (sql/026). Quem registra é
// quem cuida do cardápio (aba Cardápio); o Dashboard lê pelo relatório.
productionRouter.get(
  '/',
  requireAuth,
  requirePermission('cardapio', 'dashboard'),
  productionController.list
);
productionRouter.put(
  '/',
  requireAuth,
  requirePermission('cardapio'),
  audit('producao_registrada'),
  productionController.save
);

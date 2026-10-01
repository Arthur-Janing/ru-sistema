import { Router } from 'express';
import * as notificationsController from '../controllers/notifications.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { pushSubscriptionLimiter } from '../middleware/rateLimit';

export const notificationsRouter = Router();

// Públicas: avisos em vigor (central do app) e inscrição do aparelho para
// receber push — sem login (RF14). pushSubscriptionLimiter porque a
// inscrição é aberta e grava no banco (ver middleware/rateLimit.ts).
notificationsRouter.get('/', notificationsController.listActive);
notificationsRouter.get('/push/config', notificationsController.pushConfig);
notificationsRouter.post(
  '/push/subscriptions',
  pushSubscriptionLimiter,
  notificationsController.subscribe
);
notificationsRouter.delete(
  '/push/subscriptions',
  pushSubscriptionLimiter,
  notificationsController.unsubscribe
);

// Admin: escrever/enviar, histórico e remoção.
notificationsRouter.get('/admin', requireAuth, requireAdmin, notificationsController.listAll);
notificationsRouter.post('/', requireAuth, requireAdmin, notificationsController.create);
notificationsRouter.delete('/:id', requireAuth, requireAdmin, notificationsController.remove);

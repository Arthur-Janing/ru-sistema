import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';

export const authRouter = Router();

authRouter.post('/signup', authController.signup);
authRouter.post('/login', authController.login);
authRouter.get('/me', requireAuth, authController.me);

// RF12 — gerenciamento de usuários (promover/rebaixar a admin). Admin only.
authRouter.get('/users', requireAuth, requireAdmin, authController.listUsers);
authRouter.patch('/users/:id/role', requireAuth, requireAdmin, authController.updateRole);

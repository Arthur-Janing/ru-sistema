import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';

export const authRouter = Router();

authRouter.post('/signup', authController.signup);
authRouter.post('/login', authController.login);
authRouter.get('/me', requireAuth, authController.me);

// RF12 — recuperação de senha (Supabase Auth). Ambas públicas: a primeira só
// dispara um e-mail, a segunda exige o token de recuperação recebido nele.
authRouter.post('/forgot-password', authController.forgotPassword);
authRouter.post('/reset-password', authController.resetPassword);

// RF12 — gerenciamento de usuários (promover/rebaixar a admin). Admin only.
authRouter.get('/users', requireAuth, requireAdmin, authController.listUsers);
authRouter.patch('/users/:id/role', requireAuth, requireAdmin, authController.updateRole);

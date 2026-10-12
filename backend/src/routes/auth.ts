import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimit';

export const authRouter = Router();

// authLimiter em toda rota de login/cadastro/recuperação — evita força
// bruta de senha e spam de contas (ver middleware/rateLimit.ts).
authRouter.post('/signup', authLimiter, authController.signup);
authRouter.post('/login', authLimiter, authController.login);
// Renovação da sessão (refresh_token do login). Sem authLimiter: um painel
// aberto renova uma vez por hora e o refresh_token não é adivinhável por
// força bruta; o limiter do login não pode travar quem já está logado.
authRouter.post('/refresh', authController.refresh);
authRouter.get('/me', requireAuth, authController.me);

// RF12 — recuperação de senha (Supabase Auth). Ambas públicas: a primeira só
// dispara um e-mail, a segunda exige o token de recuperação recebido nele.
authRouter.post('/forgot-password', authLimiter, authController.forgotPassword);
authRouter.post('/reset-password', authLimiter, authController.resetPassword);
// RF12 — troca de senha dentro do painel (logado + senha atual). Passa pelo
// authLimiter porque confere a senha atual: é uma porta de força bruta como
// o login.
authRouter.post('/change-password', authLimiter, requireAuth, authController.changePassword);

// RF12 — gerenciamento de usuários (promover/rebaixar a admin). Admin only.
authRouter.get('/users', requireAuth, requireAdmin, authController.listUsers);
authRouter.patch('/users/:id/role', requireAuth, requireAdmin, authController.updateRole);

import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { requireAdmin, requireAuth, requirePermission } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimit';

export const authRouter = Router();

// Não há cadastro público: contas só por convite de um admin (POST
// /auth/users/invite) — ver auth.service.ts, inviteUser.

// authLimiter em toda rota que confere senha ou dispara e-mail — evita força
// bruta de senha e spam de e-mails (ver middleware/rateLimit.ts).
authRouter.post('/login', authLimiter, authController.login);
// Renovação da sessão (refresh_token do login). Sem authLimiter: um painel
// aberto renova uma vez por hora e o refresh_token não é adivinhável por
// força bruta; o limiter do login não pode travar quem já está logado.
authRouter.post('/refresh', authController.refresh);
// "Sair" encerra a sessão também no Supabase (não só apaga os tokens do navegador)
authRouter.post('/logout', requireAuth, authController.logout);
authRouter.get('/me', requireAuth, authController.me);

// RF12 — recuperação de senha (Supabase Auth). Ambas públicas: a primeira só
// dispara um e-mail, a segunda exige o token recebido nele (redefinição ou
// convite).
authRouter.post('/forgot-password', authLimiter, authController.forgotPassword);
authRouter.post('/reset-password', authLimiter, authController.resetPassword);
// RF12 — troca de senha dentro do painel (logado + senha atual). Passa pelo
// authLimiter porque confere a senha atual: é uma porta de força bruta como
// o login.
authRouter.post('/change-password', authLimiter, requireAuth, authController.changePassword);

// RF12 — gerenciamento de usuários: convidar, cancelar convite pendente,
// trocar o papel (admin/nutricionista/usuario) e liberar abas para a
// nutricionista. Só admin — nunca liberável como aba: quem muda papéis
// poderia liberar tudo para si mesmo.
authRouter.get('/users', requireAuth, requireAdmin, authController.listUsers);
authRouter.post('/users/invite', requireAuth, requireAdmin, authController.inviteUser);
authRouter.delete('/users/:id/invite', requireAuth, requireAdmin, authController.cancelInvite);
authRouter.patch('/users/:id/role', requireAuth, requireAdmin, authController.updateRole);
authRouter.patch(
  '/users/:id/permissions',
  requireAuth,
  requireAdmin,
  authController.updatePermissions
);
// RF08 — quem pode ser responsável por uma denúncia (admins e nutricionistas
// com a aba Denúncias). Só id e nome: a aba Denúncias não dá acesso à lista
// completa de usuários.
authRouter.get(
  '/assignees',
  requireAuth,
  requirePermission('denuncias'),
  authController.listAssignees
);

import { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { handleServiceError } from '../utils/service-error';
import { isValidEmail, isValidPassword, isValidRole, normalizeName } from '../utils/validation';

export async function signup(req: Request, res: Response) {
  const { email, password, name } = req.body ?? {};
  const normalizedName = normalizeName(name);

  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'email é obrigatório e deve ser um e-mail válido' });
  }
  // mesma regra da redefinição de senha (reset-password): antes o cadastro
  // aceitava senha de 6 caracteres que a redefinição depois recusava
  if (!isValidPassword(password)) {
    return res
      .status(400)
      .json({ error: 'password é obrigatório e deve ter pelo menos 8 caracteres' });
  }
  if (!normalizedName) {
    return res.status(400).json({ error: 'name é obrigatório (até 120 caracteres)' });
  }

  try {
    const user = await authService.signup({
      email: email.trim(),
      password,
      name: normalizedName,
    });
    return res.status(201).json(user);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function login(req: Request, res: Response) {
  const { email, password } = req.body ?? {};

  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return res.status(400).json({ error: 'email e password são obrigatórios' });
  }

  try {
    const session = await authService.login(email.trim(), password);
    return res.json(session);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF12 — renova a sessão com o refresh_token devolvido no login. Sem isso o
// access_token do Supabase vencia em 1 hora e o admin era "deslogado" no meio
// do cadastro do cardápio, com erro de token inválido em cada ação.
export async function refresh(req: Request, res: Response) {
  const { refreshToken } = req.body ?? {};

  if (typeof refreshToken !== 'string' || !refreshToken) {
    return res.status(400).json({ error: 'refreshToken é obrigatório' });
  }

  try {
    const session = await authService.refreshSession(refreshToken);
    return res.json(session);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export function me(req: Request, res: Response) {
  return res.json(req.user);
}

// RF12 — solicita o e-mail de redefinição de senha. Sempre responde com a
// mesma mensagem genérica, exista ou não o e-mail (evita enumeração de contas).
export async function forgotPassword(req: Request, res: Response) {
  const { email } = req.body ?? {};

  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'email é obrigatório' });
  }

  try {
    await authService.forgotPassword(email.trim());
  } catch (err) {
    // ex.: SUPABASE_ANON_KEY ausente — não pode virar a página de erro HTML
    // padrão do Express nem revelar nada sobre a conta
    console.error('Erro ao solicitar redefinição de senha:', err);
  }
  return res.json({ message: 'Se o e-mail existir, enviamos um link de redefinição de senha.' });
}

// RF12 — troca a senha a partir do token de recuperação recebido por e-mail.
export async function resetPassword(req: Request, res: Response) {
  const { accessToken, newPassword } = req.body ?? {};

  if (!accessToken || typeof accessToken !== 'string') {
    return res.status(400).json({ error: 'accessToken é obrigatório' });
  }

  if (!isValidPassword(newPassword)) {
    return res
      .status(400)
      .json({ error: 'newPassword é obrigatório e deve ter pelo menos 8 caracteres' });
  }

  try {
    await authService.resetPassword(accessToken, newPassword);
    return res.json({ message: 'Senha redefinida com sucesso.' });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF12 — troca a senha do próprio usuário logado (exige a senha atual).
export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = req.body ?? {};

  if (typeof currentPassword !== 'string' || !currentPassword) {
    return res.status(400).json({ error: 'currentPassword é obrigatório' });
  }

  if (!isValidPassword(newPassword)) {
    return res
      .status(400)
      .json({ error: 'newPassword é obrigatório e deve ter pelo menos 8 caracteres' });
  }

  if (newPassword === currentPassword) {
    return res.status(400).json({ error: 'A nova senha deve ser diferente da atual' });
  }

  try {
    await authService.changePassword(req.user!, currentPassword, newPassword);
    return res.json({ message: 'Senha alterada com sucesso.' });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF12 — lista usuários para a tela de gerenciamento de usuários. Admin only
// (requireAuth + requireAdmin na rota, ver routes/auth.ts).
export async function listUsers(_req: Request, res: Response) {
  try {
    const users = await authService.listUsersWithProfiles();
    return res.json(users);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF12 — promove/rebaixa um usuário (admin/usuario). Admin only.
export async function updateRole(req: Request, res: Response) {
  const id = req.params.id as string;
  const { role } = req.body ?? {};

  if (!isValidRole(role)) {
    return res.status(400).json({ error: "role é obrigatório e deve ser 'admin' ou 'usuario'" });
  }

  // O painel já esconde o botão na própria linha; aqui é a garantia de
  // verdade: um admin que se rebaixasse perderia o acesso ao painel na hora
  // e, se fosse o único, ninguém mais conseguiria administrar.
  if (id === req.user!.id) {
    return res.status(400).json({ error: 'Você não pode alterar o seu próprio papel' });
  }

  try {
    const user = await authService.updateUserRole(id, role);
    return res.json(user);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

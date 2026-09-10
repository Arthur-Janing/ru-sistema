import { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { handleServiceError } from '../utils/service-error';
import { isValidRole } from '../utils/validation';

export async function signup(req: Request, res: Response) {
  const { email, password, name } = req.body ?? {};

  if (!email || !password || !name) {
    return res.status(400).json({ error: 'email, password e name são obrigatórios' });
  }

  try {
    const user = await authService.signup({ email, password, name });
    return res.status(201).json(user);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function login(req: Request, res: Response) {
  const { email, password } = req.body ?? {};

  if (!email || !password) {
    return res.status(400).json({ error: 'email e password são obrigatórios' });
  }

  try {
    const session = await authService.login(email, password);
    return res.json(session);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export function me(req: Request, res: Response) {
  return res.json(req.user);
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

  try {
    const user = await authService.updateUserRole(id, role);
    return res.json(user);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

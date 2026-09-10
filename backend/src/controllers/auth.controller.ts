import { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { handleServiceError } from '../utils/service-error';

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

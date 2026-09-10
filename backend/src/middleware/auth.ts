import { NextFunction, Request, Response } from 'express';
import { supabase } from '../lib/supabase';
import { UserRole } from '../types/profile';
// Aumento do Express.Request (req.user) está em types/express.d.ts

/**
 * Valida o token Supabase enviado em "Authorization: Bearer <token>"
 * e carrega o papel (admin/usuario) da tabela profiles.
 * Toda rota protegida deve usar este middleware — nunca confiar em
 * esconder botões/rotas só no frontend (RNF Segurança).
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token de autenticação ausente' });
  }

  const token = authHeader.slice('Bearer '.length).trim();

  const { data: authData, error: authError } = await supabase.auth.getUser(token);

  if (authError || !authData?.user) {
    return res.status(401).json({ error: 'Token inválido ou expirado' });
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('name, role')
    .eq('id', authData.user.id)
    .single();

  if (profileError || !profile) {
    return res.status(403).json({ error: 'Perfil do usuário não encontrado' });
  }

  req.user = {
    id: authData.user.id,
    email: authData.user.email,
    name: profile.name,
    role: profile.role as UserRole,
  };

  next();
}

/**
 * Exige que o usuário autenticado tenha um dos papéis informados.
 * Usar depois de requireAuth: requireAuth, requireRole('admin')
 */
export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Não autenticado' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Acesso negado para este papel' });
    }

    next();
  };
}

export const requireAdmin = requireRole('admin');

import { NextFunction, Request, Response } from 'express';
import { supabase } from '../lib/supabase';
import { AdminPermission, effectivePermissions, UserRole } from '../types/profile';
// Aumento do Express.Request (req.user) está em types/express.d.ts

const SERVICE_UNAVAILABLE_MESSAGE =
  'Serviço de autenticação indisponível no momento. Tente novamente em instantes.';

// Código do PostgREST quando .single() não encontra nenhuma linha.
const PROFILE_NOT_FOUND_CODE = 'PGRST116';

/**
 * Valida o token Supabase enviado em "Authorization: Bearer <token>"
 * e carrega o papel (admin/nutricionista/usuario) e as abas liberadas da
 * tabela profiles.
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

  if (authError) {
    // Só erro 4xx do Auth significa "token inválido/expirado". Falha de
    // infraestrutura (projeto pausado, 5xx, sem rede — status ausente/0) ou
    // rate limit do Supabase NÃO pode virar 401: o frontend trata 401 como
    // sessão inválida e desloga o usuário por causa de um problema que não é
    // dele (mesmo motivo do mapeamento de erros em auth.service.ts, login()).
    const status = authError.status ?? 0;

    if (status >= 400 && status < 500 && status !== 429) {
      return res.status(401).json({ error: 'Token inválido ou expirado' });
    }

    console.error('Serviço de autenticação indisponível (getUser):', authError);
    return res.status(503).json({ error: SERVICE_UNAVAILABLE_MESSAGE });
  }

  if (!authData?.user) {
    return res.status(401).json({ error: 'Token inválido ou expirado' });
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('name, role, permissions, is_super_admin')
    .eq('id', authData.user.id)
    .single();

  // "Nenhuma linha" (PGRST116) é um perfil que realmente não existe -> 403.
  // Qualquer outro erro da consulta é o banco indisponível -> 503, não 403.
  if (profileError && profileError.code !== PROFILE_NOT_FOUND_CODE) {
    console.error('Banco indisponível ao carregar o perfil:', profileError);
    return res.status(503).json({ error: SERVICE_UNAVAILABLE_MESSAGE });
  }

  if (!profile) {
    return res.status(403).json({ error: 'Perfil do usuário não encontrado' });
  }

  const role = profile.role as UserRole;
  req.user = {
    id: authData.user.id,
    email: authData.user.email,
    name: profile.name,
    role,
    permissions: effectivePermissions(role, profile.permissions),
    // a 023 garante no banco que super admin é admin; conferir o papel aqui
    // também é o que vale se alguém mexer no check
    isSuperAdmin: role === 'admin' && profile.is_super_admin === true,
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

/**
 * Exige o super admin (admin com profiles.is_super_admin — sql/023): a aba
 * Logs, com o que todos os outros fizeram no painel. Usar depois de
 * requireAuth: requireAuth, requireSuperAdmin
 */
export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Não autenticado' });
  }

  if (!req.user.isSuperAdmin) {
    return res.status(403).json({ error: 'Acesso restrito ao super admin' });
  }

  next();
}

export function hasPermission(user: Request['user'], ...permissions: AdminPermission[]): boolean {
  return !!user && permissions.some((p) => user.permissions.includes(p));
}

/**
 * Exige acesso a pelo menos uma das abas informadas (RF12). Admin passa
 * sempre; nutricionista só se o admin liberou a aba; usuario nunca. Usar
 * depois de requireAuth: requireAuth, requirePermission('cardapio')
 */
export function requirePermission(...permissions: AdminPermission[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Não autenticado' });
    }

    if (!hasPermission(req.user, ...permissions)) {
      return res.status(403).json({ error: 'Acesso negado a esta seção do painel' });
    }

    next();
  };
}

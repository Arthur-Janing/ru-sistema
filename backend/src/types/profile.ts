// Tipos ligados a Profile (RF12 — Gerenciamento de Usuários).
// Espelha a tabela public.profiles (ver sql/001_create_profiles.sql e
// sql/022_add_nutricionista_role.sql).

export const USER_ROLES = ['admin', 'nutricionista', 'usuario'] as const;
export type UserRole = (typeof USER_ROLES)[number];

// Abas do painel que um admin pode liberar para a nutricionista (mesmos ids
// do frontend e do check de profiles.permissions). "usuarios" fica de fora de
// propósito: quem gerencia papéis poderia liberar tudo para si mesmo.
export const ADMIN_PERMISSIONS = [
  'dashboard',
  'historico',
  'denuncias',
  'perguntas',
  'cardapio',
  'avisos',
] as const;
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export interface AuthenticatedUser {
  id: string;
  email: string | undefined;
  name: string;
  role: UserRole;
  // abas que este usuário pode usar: admin = todas, nutricionista = as
  // liberadas pelo admin, usuario = nenhuma
  permissions: AdminPermission[];
  // admin que também vê a aba Logs (profiles.is_super_admin, só muda por
  // SQL — ver sql/023)
  isSuperAdmin: boolean;
}

// Permissões efetivas a partir do que está gravado em profiles.
export function effectivePermissions(role: UserRole, stored: unknown): AdminPermission[] {
  if (role === 'admin') return [...ADMIN_PERMISSIONS];
  if (role !== 'nutricionista' || !Array.isArray(stored)) return [];
  return ADMIN_PERMISSIONS.filter((p) => stored.includes(p));
}

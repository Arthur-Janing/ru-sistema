// Tipos ligados a Profile (RF12 — Gerenciamento de Usuários).
// Espelha a tabela public.profiles (ver sql/001_create_profiles.sql).

export type UserRole = 'admin' | 'usuario';

export interface AuthenticatedUser {
  id: string;
  email: string | undefined;
  name: string;
  role: UserRole;
}

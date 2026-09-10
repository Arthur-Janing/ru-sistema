import { AuthenticatedUser } from './profile';

// Aumenta o Request do Express com o usuário autenticado carregado pelo
// middleware requireAuth (ver middleware/auth.ts).
declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export {};

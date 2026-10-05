import { timingSafeEqual } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

// Protege rotas chamadas por um job agendado (GitHub Actions), não por uma
// pessoa logada — não tem token de usuário nem sentido em pedir um. A
// comparação é por segredo compartilhado, enviado como
// "Authorization: Bearer <segredo>", igual ao de uma API key simples.
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  // tamanhos diferentes: timingSafeEqual lançaria em vez de devolver false
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function requireCleanupSecret(req: Request, res: Response, next: NextFunction) {
  const configured = process.env.ATTACHMENTS_CLEANUP_SECRET;

  if (!configured) {
    return res
      .status(503)
      .json({ error: 'Limpeza de anexos não configurada (falta ATTACHMENTS_CLEANUP_SECRET).' });
  }

  const header = req.headers.authorization;
  const provided = header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : null;

  if (!provided || !safeEqual(provided, configured)) {
    return res.status(401).json({ error: 'Não autorizado' });
  }

  next();
}

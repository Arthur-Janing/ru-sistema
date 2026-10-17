import { NextFunction, Request, Response } from 'express';

// RNF Segurança — cabeçalhos de toda resposta da API. É uma API JSON: nada
// daqui deve ser interpretado como página pelo navegador, aberto dentro de
// outro site nem guardado em cache — as respostas do painel trazem
// denúncias, avaliações e e-mails dos admins, que não podem ficar no disco de
// um computador compartilhado nem num proxy no meio do caminho.
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
}

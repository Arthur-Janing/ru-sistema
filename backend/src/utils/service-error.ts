import { Response } from 'express';

// Erro "esperado" de regra de negócio, com o status HTTP que o controller
// deve devolver (ex.: credenciais inválidas -> 401). Serviços lançam
// ServiceError; controllers capturam e traduzem para a resposta HTTP.
export class ServiceError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'ServiceError';
    this.statusCode = statusCode;
  }
}

// Código do Postgres (invalid_text_representation) quando o id da URL nem é
// um uuid ("abc" em DELETE /menu/abc): para quem chamou, é um registro que
// não existe (404) — não uma falha do servidor (500 com log de erro).
export const INVALID_ID = '22P02';

// Código do Postgres (check_violation) quando um check da tabela recusa a
// gravação — ex.: rebaixar um super admin (sql/023).
export const CHECK_VIOLATION = '23514';

// Handler padrão usado nos controllers: devolve o status/mensagem de um
// ServiceError, ou 500 genérico para qualquer erro inesperado (logado no
// console para investigação).
export function handleServiceError(res: Response, err: unknown) {
  if (err instanceof ServiceError) {
    return res.status(err.statusCode).json({ error: err.message });
  }

  console.error('Erro inesperado:', err);
  return res.status(500).json({ error: 'Erro inesperado' });
}

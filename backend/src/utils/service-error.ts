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

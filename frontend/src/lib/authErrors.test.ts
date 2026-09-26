import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { loginErrorMessage } from './authErrors';

describe('loginErrorMessage', () => {
  it('401 é credencial inválida', () => {
    expect(loginErrorMessage(new ApiError('Credenciais inválidas', 401))).toBe(
      'E-mail ou senha inválidos.'
    );
  });

  it.each([
    [429, 'Muitas tentativas. Tente novamente em alguns minutos.'],
    [503, 'Serviço de autenticação indisponível no momento. Tente novamente em instantes.'],
    [403, 'Perfil do usuário não encontrado'],
  ])('%i mostra a mensagem do servidor, não "senha inválida"', (status, message) => {
    expect(loginErrorMessage(new ApiError(message, status))).toBe(message);
  });

  it('falha de rede/CORS (erro que não é ApiError) vira mensagem de conexão', () => {
    expect(loginErrorMessage(new TypeError('Failed to fetch'))).toMatch(/conectar ao servidor/);
  });
});

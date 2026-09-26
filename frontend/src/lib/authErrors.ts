import { ApiError } from './api';

// RF12 — mensagem exibida quando o login falha. Só 401 significa "credencial
// inválida"; qualquer outra falha (429 rate limit, 503 serviço de auth fora do
// ar, 403 sem perfil, falha de rede/CORS) precisa de mensagem própria, senão o
// usuário acha que errou a senha quando o problema é o serviço.
export function loginErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    return err.status === 401 ? 'E-mail ou senha inválidos.' : err.message;
  }

  return 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.';
}

// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import { AdminLogin } from './AdminLogin';

// RF12 — login e "esqueci minha senha". A mensagem de erro precisa refletir a
// causa real: só 401 é "senha inválida"; serviço fora do ar e falha de rede
// não podem parecer erro de credencial.

const login = vi.fn();
const post = vi.fn();

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ login }) }));
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { post: (...args: unknown[]) => post(...args) },
}));

async function fillLogin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('E-mail'), 'fulano@example.com');
  await user.type(screen.getByLabelText('Senha'), 'segredo123');
  await user.click(screen.getByRole('button', { name: /entrar/i }));
}

describe('AdminLogin', () => {
  beforeEach(() => {
    login.mockReset();
    post.mockReset();
  });
  afterEach(cleanup);

  it('envia e-mail e senha para o login', async () => {
    login.mockResolvedValue({});
    const user = userEvent.setup();
    render(<AdminLogin />);

    await fillLogin(user);

    expect(login).toHaveBeenCalledWith('fulano@example.com', 'segredo123');
  });

  it('401 mostra "E-mail ou senha inválidos"', async () => {
    login.mockRejectedValue(new ApiError('Credenciais inválidas', 401));
    const user = userEvent.setup();
    render(<AdminLogin />);

    await fillLogin(user);

    expect(await screen.findByText('E-mail ou senha inválidos.')).toBeTruthy();
  });

  it('503 (serviço de autenticação fora do ar) NÃO parece senha errada', async () => {
    login.mockRejectedValue(new ApiError('Serviço de autenticação indisponível no momento.', 503));
    const user = userEvent.setup();
    render(<AdminLogin />);

    await fillLogin(user);

    expect(await screen.findByText(/indisponível/)).toBeTruthy();
    expect(screen.queryByText('E-mail ou senha inválidos.')).toBeNull();
  });

  it('falha de rede/CORS mostra aviso de conexão', async () => {
    login.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    render(<AdminLogin />);

    await fillLogin(user);

    expect(await screen.findByText(/conectar ao servidor/)).toBeTruthy();
    expect(screen.queryByText('E-mail ou senha inválidos.')).toBeNull();
  });

  it('"Esqueci minha senha" pede o e-mail, chama a API e confirma sem revelar se a conta existe', async () => {
    post.mockResolvedValue({ message: 'ok' });
    const user = userEvent.setup();
    render(<AdminLogin />);

    await user.click(screen.getByRole('button', { name: 'Esqueci minha senha' }));
    expect(screen.getByRole('heading', { name: 'Redefinir senha' })).toBeTruthy();

    await user.type(screen.getByLabelText('E-mail'), 'fulano@example.com');
    await user.click(screen.getByRole('button', { name: 'Enviar link de redefinição' }));

    expect(post).toHaveBeenCalledWith(
      '/auth/forgot-password',
      { email: 'fulano@example.com' },
      { auth: false }
    );
    expect(await screen.findByText(/Se o e-mail existir/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Voltar ao login' }));
    expect(screen.getByRole('heading', { name: 'Painel administrativo' })).toBeTruthy();
  });

  it('"Criar conta" cadastra pela API e entra em seguida (conta nasce sem acesso)', async () => {
    post.mockResolvedValue({ id: 'user-2', role: 'usuario' });
    login.mockResolvedValue({});
    const user = userEvent.setup();
    render(<AdminLogin />);

    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(screen.getByRole('heading', { name: 'Criar conta' })).toBeTruthy();

    await user.type(screen.getByLabelText('Nome'), 'Beltrano');
    await user.type(screen.getByLabelText('E-mail'), 'beltrano@example.com');
    await user.type(screen.getByLabelText('Senha'), 'senha-forte-1');
    await user.type(screen.getByLabelText('Confirmar senha'), 'senha-forte-1');
    await user.click(screen.getByRole('button', { name: /criar conta/i }));

    expect(post).toHaveBeenCalledWith(
      '/auth/signup',
      { name: 'Beltrano', email: 'beltrano@example.com', password: 'senha-forte-1' },
      { auth: false }
    );
    expect(login).toHaveBeenCalledWith('beltrano@example.com', 'senha-forte-1');
  });

  it('"Criar conta" barra senha curta e senhas diferentes antes de chamar a API', async () => {
    const user = userEvent.setup();
    render(<AdminLogin />);

    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    await user.type(screen.getByLabelText('Nome'), 'Beltrano');
    await user.type(screen.getByLabelText('E-mail'), 'beltrano@example.com');
    await user.type(screen.getByLabelText('Senha'), 'curta');
    await user.type(screen.getByLabelText('Confirmar senha'), 'curta');
    await user.click(screen.getByRole('button', { name: /criar conta/i }));
    expect(await screen.findByText(/pelo menos 8 caracteres/)).toBeTruthy();

    await user.clear(screen.getByLabelText('Senha'));
    await user.type(screen.getByLabelText('Senha'), 'senha-forte-1');
    await user.click(screen.getByRole('button', { name: /criar conta/i }));
    expect(await screen.findByText('As senhas não coincidem.')).toBeTruthy();

    expect(post).not.toHaveBeenCalled();
    expect(login).not.toHaveBeenCalled();
  });

  it('"Criar conta" mostra o erro da API (ex.: e-mail já cadastrado)', async () => {
    post.mockRejectedValue(new ApiError('Já existe uma conta com esse e-mail.', 409));
    const user = userEvent.setup();
    render(<AdminLogin />);

    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    await user.type(screen.getByLabelText('Nome'), 'Beltrano');
    await user.type(screen.getByLabelText('E-mail'), 'beltrano@example.com');
    await user.type(screen.getByLabelText('Senha'), 'senha-forte-1');
    await user.type(screen.getByLabelText('Confirmar senha'), 'senha-forte-1');
    await user.click(screen.getByRole('button', { name: /criar conta/i }));

    expect(await screen.findByText(/Já existe uma conta/)).toBeTruthy();
    expect(login).not.toHaveBeenCalled();
  });

  it('"Esqueci minha senha" mostra o erro da API (ex.: 429 rate limit)', async () => {
    post.mockRejectedValue(
      new ApiError('Muitas tentativas. Tente novamente em alguns minutos.', 429)
    );
    const user = userEvent.setup();
    render(<AdminLogin />);

    await user.click(screen.getByRole('button', { name: 'Esqueci minha senha' }));
    await user.type(screen.getByLabelText('E-mail'), 'fulano@example.com');
    await user.click(screen.getByRole('button', { name: 'Enviar link de redefinição' }));

    expect(await screen.findByText(/Muitas tentativas/)).toBeTruthy();
  });
});

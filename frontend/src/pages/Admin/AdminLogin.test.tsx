// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import { AdminLogin } from './AdminLogin';

// RF12 — login e "esqueci minha senha" (sem cadastro público). A mensagem de
// erro precisa refletir a causa real: só 401 é "senha inválida"; serviço fora
// do ar e falha de rede não podem parecer erro de credencial.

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

  // as contas são criadas por convite de um admin (aba Usuários); a tela de
  // login não oferece mais cadastro
  it('não oferece cadastro público e explica que o acesso é por convite', () => {
    render(<AdminLogin />);

    expect(screen.queryByRole('button', { name: /criar conta/i })).toBeNull();
    expect(screen.getByText(/acesso ao painel é por convite/)).toBeTruthy();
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

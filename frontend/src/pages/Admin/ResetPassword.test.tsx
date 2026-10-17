// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import { ResetPassword } from './ResetPassword';

// RF12 — tela aberta pelo link de redefinição de senha do e-mail. O token de
// recuperação só é repassado ao backend (POST /auth/reset-password), o
// frontend nunca fala com o Supabase direto.

const post = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { post: (...args: unknown[]) => post(...args) },
}));

function submitForm() {
  // fireEvent.submit ignora a validação nativa (minLength) e exercita a
  // validação em JavaScript, que é a que roda quando o navegador não barra.
  const form = screen.getByRole('button', { name: /salvar nova senha/i }).closest('form')!;
  fireEvent.submit(form);
}

describe('ResetPassword', () => {
  beforeEach(() => {
    // com chaves de propósito: um beforeEach que RETORNA algo (mockReset devolve
    // o próprio mock) é tratado pelo vitest como função de limpeza e seria chamado.
    post.mockReset();
  });
  afterEach(cleanup);

  it('recusa senha com menos de 8 caracteres sem chamar a API', async () => {
    const user = userEvent.setup();
    render(<ResetPassword accessToken="tok123" onDone={vi.fn()} />);

    await user.type(screen.getByLabelText('Nova senha'), 'curta');
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'curta');
    submitForm();

    expect(await screen.findByText('A senha precisa ter pelo menos 8 caracteres.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('recusa quando as senhas não coincidem sem chamar a API', async () => {
    const user = userEvent.setup();
    render(<ResetPassword accessToken="tok123" onDone={vi.fn()} />);

    await user.type(screen.getByLabelText('Nova senha'), 'senha-nova-123');
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'senha-nova-999');
    await user.click(screen.getByRole('button', { name: /salvar nova senha/i }));

    expect(await screen.findByText('As senhas não coincidem.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('envia o token de recuperação e a nova senha ao backend, sem sessão anexada', async () => {
    post.mockResolvedValue({ message: 'ok' });
    const onDone = vi.fn();
    const user = userEvent.setup();
    render(<ResetPassword accessToken="tok123" onDone={onDone} />);

    await user.type(screen.getByLabelText('Nova senha'), 'senha-nova-123');
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'senha-nova-123');
    await user.click(screen.getByRole('button', { name: /salvar nova senha/i }));

    expect(post).toHaveBeenCalledWith(
      '/auth/reset-password',
      { accessToken: 'tok123', newPassword: 'senha-nova-123' },
      { auth: false }
    );
    expect(await screen.findByText('Senha redefinida com sucesso.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Ir para o login' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  // o mesmo formulário define a senha de quem recebeu convite de um admin
  it('no modo convite fala em criar a senha e manda o token do convite', async () => {
    post.mockResolvedValue({ message: 'ok' });
    const onDone = vi.fn();
    const user = userEvent.setup();
    render(<ResetPassword accessToken="tok-convite" mode="invite" onDone={onDone} />);

    expect(screen.getByRole('heading', { name: 'Criar sua senha' })).toBeTruthy();
    await user.type(screen.getByLabelText('Senha'), 'senha-nova-123');
    await user.type(screen.getByLabelText('Confirmar senha'), 'senha-nova-123');
    await user.click(screen.getByRole('button', { name: /criar senha/i }));

    expect(post).toHaveBeenCalledWith(
      '/auth/reset-password',
      { accessToken: 'tok-convite', newPassword: 'senha-nova-123' },
      { auth: false }
    );
    expect(await screen.findByText(/Senha criada/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Ir para o login' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('mostra o erro da API quando o link expirou (401)', async () => {
    post.mockRejectedValue(new ApiError('Link de redefinição inválido ou expirado', 401));
    const user = userEvent.setup();
    render(<ResetPassword accessToken="tok-velho" onDone={vi.fn()} />);

    await user.type(screen.getByLabelText('Nova senha'), 'senha-nova-123');
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'senha-nova-123');
    await user.click(screen.getByRole('button', { name: /salvar nova senha/i }));

    expect(await screen.findByText('Link de redefinição inválido ou expirado')).toBeTruthy();
    expect(screen.queryByText('Senha redefinida com sucesso.')).toBeNull();
  });
});

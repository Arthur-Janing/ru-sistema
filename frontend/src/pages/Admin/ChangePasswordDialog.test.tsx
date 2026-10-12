// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import { ChangePasswordDialog } from './ChangePasswordDialog';

// RF12 — troca de senha dentro do painel.

const post = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { post: (...args: unknown[]) => post(...args) },
}));

async function fill(user: ReturnType<typeof userEvent.setup>, values: [string, string, string]) {
  const labels = ['Senha atual', 'Nova senha', 'Confirmar nova senha'];
  for (const [i, label] of labels.entries()) {
    const input = screen.getByLabelText(label);
    await user.clear(input);
    if (values[i]) await user.type(input, values[i]);
  }
  await user.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
}

describe('ChangePasswordDialog', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({ message: 'ok' });
  });
  afterEach(cleanup);

  it('valida tamanho, confirmação e senha repetida antes de chamar a API', async () => {
    const user = userEvent.setup();
    render(<ChangePasswordDialog open onClose={() => {}} />);

    await fill(user, ['antiga-123', 'curta', 'curta']);
    expect(await screen.findByText(/pelo menos 8 caracteres/)).toBeTruthy();

    await fill(user, ['antiga-123', 'nova-senha-1', 'nova-senha-2']);
    expect(await screen.findByText('A confirmação não confere com a nova senha.')).toBeTruthy();

    await fill(user, ['mesma-senha-1', 'mesma-senha-1', 'mesma-senha-1']);
    expect(await screen.findByText('A nova senha deve ser diferente da atual.')).toBeTruthy();

    expect(post).not.toHaveBeenCalled();
  });

  it('manda senha atual e nova para a API e mostra sucesso', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ChangePasswordDialog open onClose={onClose} />);

    await fill(user, ['antiga-123', 'nova-senha-123', 'nova-senha-123']);

    expect(post).toHaveBeenCalledWith('/auth/change-password', {
      currentPassword: 'antiga-123',
      newPassword: 'nova-senha-123',
    });
    expect(await screen.findByText('Senha alterada com sucesso.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('mostra a mensagem da API quando a senha atual está errada', async () => {
    post.mockRejectedValue(new ApiError('Senha atual incorreta', 400));
    const user = userEvent.setup();
    render(<ChangePasswordDialog open onClose={() => {}} />);

    await fill(user, ['errada-123', 'nova-senha-123', 'nova-senha-123']);

    expect(await screen.findByText('Senha atual incorreta')).toBeTruthy();
    expect(screen.queryByText('Senha alterada com sucesso.')).toBeNull();
  });
});

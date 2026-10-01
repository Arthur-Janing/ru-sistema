// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNotifications } from './AdminNotifications';

// RF15 — o admin escreve e envia um aviso para todos.

const get = vi.fn();
const post = vi.fn();
const del = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    delete: (...args: unknown[]) => del(...args),
  },
}));

const enviado = {
  id: 'n1',
  title: 'RU fechado',
  body: 'Feriado de 12/10.',
  priority: 'importante',
  action: 'cardapio',
  createdAt: '2026-10-01T15:00:00Z',
  expiresAt: null,
  createdByName: 'Admin',
  pushSent: 3,
  pushFailed: 1,
};

describe('AdminNotifications', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    del.mockReset();
    get.mockResolvedValue({ notifications: [], push: { enabled: true, subscribers: 4 } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(cleanup);

  it('mostra o alcance do push', async () => {
    render(<AdminNotifications />);
    expect(await screen.findByText(/4 aparelhos recebem avisos/)).toBeTruthy();
  });

  it('exige título e mensagem', async () => {
    const user = userEvent.setup();
    render(<AdminNotifications />);

    await user.click(screen.getByRole('button', { name: /enviar aviso/i }));

    expect(await screen.findByText('Preencha o título e a mensagem.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('envia o aviso com prioridade e destino escolhidos e mostra o resultado do push', async () => {
    post.mockResolvedValue(enviado);
    const user = userEvent.setup();
    render(<AdminNotifications />);
    await screen.findByText(/4 aparelhos/);

    await user.type(screen.getByLabelText('Título'), 'RU fechado');
    await user.type(screen.getByLabelText('Mensagem'), 'Feriado de 12/10.');
    await user.click(screen.getByRole('button', { name: 'Importante' }));
    await user.click(screen.getByRole('button', { name: 'Cardápio' }));
    await user.click(screen.getByRole('button', { name: /enviar aviso/i }));

    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/em 4 aparelhos/));
    expect(post).toHaveBeenCalledWith('/notifications', {
      title: 'RU fechado',
      body: 'Feriado de 12/10.',
      priority: 'importante',
      action: 'cardapio',
      expiresOn: null,
    });
    expect(await screen.findByText(/Push entregue em 3 aparelhos, 1 com falha/)).toBeTruthy();
    expect(screen.getByText('Avisos enviados').closest('.panel')?.textContent).toContain(
      'RU fechado'
    );
  });

  it('cancelar a confirmação não envia nada', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const user = userEvent.setup();
    render(<AdminNotifications />);

    await user.type(screen.getByLabelText('Título'), 'Teste');
    await user.type(screen.getByLabelText('Mensagem'), 'Teste');
    await user.click(screen.getByRole('button', { name: /enviar aviso/i }));

    expect(post).not.toHaveBeenCalled();
  });

  it('remove um aviso do histórico', async () => {
    get.mockResolvedValue({ notifications: [enviado], push: { enabled: false, subscribers: 0 } });
    del.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AdminNotifications />);

    await user.click(await screen.findByRole('button', { name: 'Remover aviso "RU fechado"' }));

    expect(del).toHaveBeenCalledWith('/notifications/n1');
    expect(screen.queryByRole('button', { name: 'Remover aviso "RU fechado"' })).toBeNull();
  });
});

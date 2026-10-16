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
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('pede confirmação num diálogo próprio (com o alcance) e envia com prioridade e destino escolhidos', async () => {
    post.mockResolvedValue(enviado);
    const user = userEvent.setup();
    render(<AdminNotifications />);
    await screen.findByText(/4 aparelhos/);

    await user.type(screen.getByLabelText('Título'), 'RU fechado');
    await user.type(screen.getByLabelText('Mensagem'), 'Feriado de 12/10.');
    await user.click(screen.getByRole('button', { name: 'Importante' }));
    await user.click(screen.getByRole('button', { name: 'Cardápio' }));
    await user.click(screen.getByRole('button', { name: /enviar aviso/i }));

    const dialog = await screen.findByRole('dialog', { name: 'Enviar aviso para todos?' });
    expect(dialog.textContent).toMatch(/em 4 aparelhos/);
    expect(post).not.toHaveBeenCalled(); // nada sai antes de confirmar

    await user.click(screen.getByRole('button', { name: 'Enviar para todos' }));

    expect(post).toHaveBeenCalledWith('/notifications', {
      title: 'RU fechado',
      body: 'Feriado de 12/10.',
      priority: 'importante',
      action: 'cardapio',
      expiresOn: null,
    });
    expect(await screen.findByText(/Push entregue em 3 aparelhos, 1 com falha/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Avisos enviados').closest('.panel')?.textContent).toContain(
      'RU fechado'
    );
  });

  it('cancelar a confirmação não envia nada e mantém o texto digitado', async () => {
    const user = userEvent.setup();
    render(<AdminNotifications />);

    await user.type(screen.getByLabelText('Título'), 'Teste');
    await user.type(screen.getByLabelText('Mensagem'), 'Teste');
    await user.click(screen.getByRole('button', { name: /enviar aviso/i }));
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe('Teste');
  });

  it('remove um aviso do histórico depois de confirmar', async () => {
    get.mockResolvedValue({ notifications: [enviado], push: { enabled: false, subscribers: 0 } });
    del.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AdminNotifications />);

    await user.click(await screen.findByRole('button', { name: 'Remover aviso "RU fechado"' }));
    await screen.findByRole('dialog', { name: 'Remover aviso?' });
    await user.click(screen.getByRole('button', { name: 'Remover' }));

    expect(del).toHaveBeenCalledWith('/notifications/n1');
    expect(screen.queryByRole('button', { name: 'Remover aviso "RU fechado"' })).toBeNull();
  });

  it('"Em vigor" segue o sino do app: sem data, só os últimos 30 dias', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-16T12:00:00Z'));
    try {
      get.mockResolvedValue({
        notifications: [
          { ...enviado, id: 'a', title: 'Sem data, recente', createdAt: '2026-10-10T12:00:00Z' },
          { ...enviado, id: 'b', title: 'Sem data, antigo', createdAt: '2026-08-01T12:00:00Z' },
          {
            ...enviado,
            id: 'c',
            title: 'Com data longa',
            createdAt: '2026-08-01T12:00:00Z',
            expiresAt: '2026-12-01T02:59:59Z',
          },
        ],
        push: { enabled: false, subscribers: 0 },
      });
      render(<AdminNotifications />);

      const badge = async (title: string) =>
        (await screen.findByText(title)).closest('li')?.querySelector('.badge:last-of-type')
          ?.textContent;
      expect(await badge('Sem data, recente')).toBe('Em vigor');
      // antes: "Em vigor" para sempre, mesmo já fora do sino
      expect(await badge('Sem data, antigo')).toBe('Vencido');
      expect(await badge('Com data longa')).toBe('Em vigor');
    } finally {
      vi.useRealTimers();
    }
  });
});

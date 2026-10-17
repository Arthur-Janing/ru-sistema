// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import type { AdminUser } from '../../types';
import { AdminUsers } from './AdminUsers';

// RF12 — contas só por convite: o admin convida, reenvia ou cancela o
// convite e promove/rebaixa entre admin e usuário.

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
const del = vi.fn();

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'eu', name: 'Eu Mesmo', role: 'admin' } }),
}));
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    patch: (...args: unknown[]) => patch(...args),
    delete: (...args: unknown[]) => del(...args),
  },
}));

const eu: AdminUser = {
  id: 'eu',
  name: 'Eu Mesmo',
  email: 'eu@ufsc.br',
  role: 'admin',
  invitePending: false,
};
const ativo: AdminUser = {
  id: 'u-ativo',
  name: 'Fulana Ativa',
  email: 'fulana@ufsc.br',
  role: 'usuario',
  invitePending: false,
};
const pendente: AdminUser = {
  id: 'u-pendente',
  name: 'Beltrano Convidado',
  email: 'beltrano@ufsc.br',
  role: 'admin',
  invitePending: true,
};

function rowOf(name: string) {
  return screen.getByText(name).closest('tr') as HTMLElement;
}

describe('AdminUsers', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    patch.mockReset();
    del.mockReset();
    get.mockResolvedValue([eu, ativo, pendente]);
  });
  afterEach(cleanup);

  it('mostra quem tem convite pendente e conta só as contas ativas', async () => {
    render(<AdminUsers />);

    await screen.findByText('Beltrano Convidado');
    expect(within(rowOf('Beltrano Convidado')).getByText('Convite pendente')).toBeTruthy();
    expect(within(rowOf('Fulana Ativa')).queryByText('Convite pendente')).toBeNull();
    expect(screen.getByText(/2 contas · 1 admin · 1 convite pendente/)).toBeTruthy();
    // a própria conta não tem ação (nem se rebaixar por engano)
    expect(within(rowOf('Eu Mesmo')).getByText('Sua conta')).toBeTruthy();
  });

  it('convida com nome, e-mail e papel escolhidos e põe o convite na lista', async () => {
    post.mockResolvedValue({
      id: 'u-novo',
      name: 'Ciclana',
      email: 'ciclana@ufsc.br',
      role: 'usuario',
      invitePending: true,
    });
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    await user.type(screen.getByLabelText('Nome'), '  Ciclana ');
    await user.type(screen.getByLabelText('E-mail'), 'ciclana@ufsc.br');
    await user.click(screen.getByRole('button', { name: 'Usuário' }));
    await user.click(screen.getByRole('button', { name: 'Enviar convite' }));

    expect(post).toHaveBeenCalledWith('/auth/users/invite', {
      name: 'Ciclana',
      email: 'ciclana@ufsc.br',
      role: 'usuario',
    });
    expect(await screen.findByText(/Convite enviado para ciclana@ufsc.br/)).toBeTruthy();
    expect(within(rowOf('Ciclana')).getByText('Convite pendente')).toBeTruthy();
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('');
  });

  it('o papel do convite começa como admin', async () => {
    post.mockResolvedValue({ ...pendente, id: 'u-novo', name: 'Ciclana' });
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    await user.type(screen.getByLabelText('Nome'), 'Ciclana');
    await user.type(screen.getByLabelText('E-mail'), 'ciclana@ufsc.br');
    await user.click(screen.getByRole('button', { name: 'Enviar convite' }));

    expect(post).toHaveBeenCalledWith(
      '/auth/users/invite',
      expect.objectContaining({ role: 'admin' })
    );
  });

  it('exige nome e e-mail antes de chamar a API', async () => {
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    await user.type(screen.getByLabelText('Nome'), 'Ciclana');
    await user.click(screen.getByRole('button', { name: 'Enviar convite' }));

    expect(await screen.findByText('Informe o nome e o e-mail da pessoa.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('mostra o erro da API (ex.: e-mail de conta que já existe)', async () => {
    post.mockRejectedValue(new ApiError('Já existe uma conta ativa com esse e-mail.', 409));
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    await user.type(screen.getByLabelText('Nome'), 'Fulana');
    await user.type(screen.getByLabelText('E-mail'), 'fulana@ufsc.br');
    await user.click(screen.getByRole('button', { name: 'Enviar convite' }));

    expect(await screen.findByText('Já existe uma conta ativa com esse e-mail.')).toBeTruthy();
    // o que foi digitado continua no formulário para corrigir
    expect((screen.getByLabelText('E-mail') as HTMLInputElement).value).toBe('fulana@ufsc.br');
  });

  it('reenvia o convite pendente com os mesmos dados', async () => {
    post.mockResolvedValue(pendente);
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    await user.click(
      within(rowOf('Beltrano Convidado')).getByRole('button', { name: /reenviar convite/i })
    );

    expect(post).toHaveBeenCalledWith('/auth/users/invite', {
      name: 'Beltrano Convidado',
      email: 'beltrano@ufsc.br',
      role: 'admin',
    });
    expect(await screen.findByText('Convite reenviado para beltrano@ufsc.br.')).toBeTruthy();
  });

  it('cancela o convite depois de confirmar e tira a pessoa da lista', async () => {
    del.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    await user.click(
      within(rowOf('Beltrano Convidado')).getByRole('button', { name: /cancelar convite/i })
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('beltrano@ufsc.br')).toBeTruthy();
    expect(del).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar convite' }));

    expect(del).toHaveBeenCalledWith('/auth/users/u-pendente/invite');
    expect(await screen.findByText('Convite de beltrano@ufsc.br cancelado.')).toBeTruthy();
    expect(screen.queryByText('Beltrano Convidado')).toBeNull();
  });

  it('"Manter convite" fecha o diálogo sem cancelar', async () => {
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    await user.click(
      within(rowOf('Beltrano Convidado')).getByRole('button', { name: /cancelar convite/i })
    );
    await user.click(screen.getByRole('button', { name: 'Manter convite' }));

    expect(del).not.toHaveBeenCalled();
    expect(screen.getByText('Beltrano Convidado')).toBeTruthy();
  });

  it('convite pendente não tem promover/rebaixar; conta ativa tem', async () => {
    patch.mockResolvedValue({ ...ativo, role: 'admin' });
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    expect(
      within(rowOf('Beltrano Convidado')).queryByRole('button', { name: /rebaixar|promover/i })
    ).toBeNull();

    await user.click(within(rowOf('Fulana Ativa')).getByRole('button', { name: /promover/i }));

    expect(patch).toHaveBeenCalledWith('/auth/users/u-ativo/role', { role: 'admin' });
    expect(
      await within(rowOf('Fulana Ativa')).findByRole('button', { name: /rebaixar/i })
    ).toBeTruthy();
  });

  it('erro ao mudar o papel aparece acima da lista (ex.: último admin)', async () => {
    get.mockResolvedValue([eu, { ...ativo, role: 'admin' }]);
    patch.mockRejectedValue(
      new ApiError('Este é o único admin ativo do sistema. Promova outra pessoa antes.', 409)
    );
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Fulana Ativa');

    await user.click(within(rowOf('Fulana Ativa')).getByRole('button', { name: /rebaixar/i }));

    expect(await screen.findByText(/único admin ativo/)).toBeTruthy();
  });
});

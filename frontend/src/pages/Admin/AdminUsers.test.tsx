// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import type { AdminUser } from '../../types';
import { AdminUsers } from './AdminUsers';

// RF12 — contas só por convite: o admin convida, reenvia ou cancela o
// convite, troca o papel (admin/nutricionista/usuário) e marca as abas do
// painel liberadas para a nutricionista.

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
  permissions: ['dashboard', 'historico', 'denuncias', 'perguntas', 'cardapio', 'avisos'],
};
const ativo: AdminUser = {
  id: 'u-ativo',
  name: 'Fulana Ativa',
  email: 'fulana@ufsc.br',
  role: 'usuario',
  invitePending: false,
  permissions: [],
};
const pendente: AdminUser = {
  id: 'u-pendente',
  name: 'Beltrano Convidado',
  email: 'beltrano@ufsc.br',
  role: 'admin',
  invitePending: true,
  permissions: ['dashboard', 'historico', 'denuncias', 'perguntas', 'cardapio', 'avisos'],
};
const nutri: AdminUser = {
  id: 'u-nutri',
  name: 'Ana Nutri',
  email: 'ana@ufsc.br',
  role: 'nutricionista',
  invitePending: false,
  permissions: ['cardapio'],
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

  it('super admin tem selo e papel fixo (só muda por SQL — sql/023)', async () => {
    const chefe: AdminUser = {
      id: 'u-chefe',
      name: 'Chefe Super',
      email: 'chefe@ufsc.br',
      role: 'admin',
      invitePending: false,
      permissions: eu.permissions,
      isSuperAdmin: true,
    };
    get.mockResolvedValue([eu, chefe, ativo]);
    render(<AdminUsers />);

    const row = rowOf(await screen.findByText('Chefe Super').then((el) => el.textContent!));
    expect(within(row).getByText('Super admin')).toBeTruthy();
    expect(within(row).getByText('Papel fixo (super admin)')).toBeTruthy();
    expect(within(row).queryByRole('combobox')).toBeNull();
    // admin comum continua com o seletor de papel
    expect(within(rowOf('Fulana Ativa')).getByRole('combobox')).toBeTruthy();
  });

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
      role: 'nutricionista',
      permissions: [],
      invitePending: true,
    });
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    await user.type(screen.getByLabelText('Nome'), '  Ciclana ');
    await user.type(screen.getByLabelText('E-mail'), 'ciclana@ufsc.br');
    await user.click(screen.getByRole('button', { name: 'Nutricionista' }));
    await user.click(screen.getByRole('button', { name: 'Enviar convite' }));

    expect(post).toHaveBeenCalledWith('/auth/users/invite', {
      name: 'Ciclana',
      email: 'ciclana@ufsc.br',
      role: 'nutricionista',
    });
    expect(await screen.findByText(/Convite enviado para ciclana@ufsc.br/)).toBeTruthy();
    expect(within(rowOf('Ciclana')).getByText('Convite pendente')).toBeTruthy();
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('');
  });

  // aluno avalia sem conta: convite é só para quem usa o painel
  it('o convite oferece só Admin e Nutricionista, sem Usuário', async () => {
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    const papel = screen.getByRole('group', { name: 'Papel' });
    expect(
      within(papel)
        .getAllByRole('button')
        .map((b) => b.textContent)
    ).toEqual(['Admin', 'Nutricionista']);
    // continua na troca de papel de quem já tem conta (tirar o acesso)
    const select = within(rowOf('Fulana Ativa')).getByRole('combobox', {
      name: 'Papel de Fulana Ativa',
    });
    expect(within(select).getByRole('option', { name: 'Usuário' })).toBeTruthy();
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

  it('convite pendente não troca de papel; conta ativa troca pelo seletor', async () => {
    patch.mockResolvedValue({ ...ativo, role: 'admin' });
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Beltrano Convidado');

    expect(within(rowOf('Beltrano Convidado')).queryByRole('combobox')).toBeNull();
    expect(within(rowOf('Eu Mesmo')).queryByRole('combobox')).toBeNull();

    await user.selectOptions(
      within(rowOf('Fulana Ativa')).getByRole('combobox', { name: 'Papel de Fulana Ativa' }),
      'admin'
    );

    expect(patch).toHaveBeenCalledWith('/auth/users/u-ativo/role', { role: 'admin' });
    expect(await within(rowOf('Fulana Ativa')).findByText('Todas')).toBeTruthy();
  });

  it('erro ao mudar o papel aparece acima da lista (ex.: último admin)', async () => {
    get.mockResolvedValue([eu, { ...ativo, role: 'admin' }]);
    patch.mockRejectedValue(
      new ApiError('Este é o único admin ativo do sistema. Promova outra pessoa antes.', 409)
    );
    const user = userEvent.setup();
    render(<AdminUsers />);
    await screen.findByText('Fulana Ativa');

    await user.selectOptions(
      within(rowOf('Fulana Ativa')).getByRole('combobox', { name: 'Papel de Fulana Ativa' }),
      'usuario'
    );

    expect(await screen.findByText(/único admin ativo/)).toBeTruthy();
  });

  describe('nutricionista', () => {
    beforeEach(() => get.mockResolvedValue([eu, ativo, nutri]));

    it('mostra as abas liberadas dela; Usuários nunca aparece', async () => {
      render(<AdminUsers />);

      const ana = within(
        await screen.findByRole('group', { name: 'Abas liberadas para Ana Nutri' })
      );
      expect((ana.getByRole('checkbox', { name: 'Cardápio' }) as HTMLInputElement).checked).toBe(
        true
      );
      expect((ana.getByRole('checkbox', { name: 'Dashboard' }) as HTMLInputElement).checked).toBe(
        false
      );
      expect(ana.queryByRole('checkbox', { name: 'Usuários' })).toBeNull();
      expect(within(rowOf('Eu Mesmo')).getByText('Todas')).toBeTruthy();
      expect(within(rowOf('Fulana Ativa')).getByText('Sem acesso ao painel')).toBeTruthy();
      expect(screen.getByText(/1 nutricionista/)).toBeTruthy();
    });

    it('marcar uma aba grava a lista inteira na ordem do painel', async () => {
      patch.mockResolvedValue({ ...nutri, permissions: ['dashboard', 'cardapio'] });
      const user = userEvent.setup();
      render(<AdminUsers />);

      const ana = within(
        await screen.findByRole('group', { name: 'Abas liberadas para Ana Nutri' })
      );
      await user.click(ana.getByRole('checkbox', { name: 'Dashboard' }));

      expect(patch).toHaveBeenCalledWith('/auth/users/u-nutri/permissions', {
        permissions: ['dashboard', 'cardapio'],
      });
      expect(
        ((await ana.findByRole('checkbox', { name: 'Dashboard' })) as HTMLInputElement).checked
      ).toBe(true);
    });

    it('trocar o papel para nutricionista mostra as abas, todas desmarcadas', async () => {
      patch.mockResolvedValue({ ...ativo, role: 'nutricionista', permissions: [] });
      const user = userEvent.setup();
      render(<AdminUsers />);
      await screen.findByText('Fulana Ativa');

      await user.selectOptions(
        within(rowOf('Fulana Ativa')).getByRole('combobox', { name: 'Papel de Fulana Ativa' }),
        'nutricionista'
      );

      expect(patch).toHaveBeenCalledWith('/auth/users/u-ativo/role', { role: 'nutricionista' });
      const fulana = within(
        await screen.findByRole('group', { name: 'Abas liberadas para Fulana Ativa' })
      );
      const boxes = fulana.getAllByRole('checkbox') as HTMLInputElement[];
      expect(boxes).toHaveLength(6);
      expect(boxes.every((b) => !b.checked)).toBe(true);
    });

    it('convida já como nutricionista', async () => {
      post.mockResolvedValue({ ...nutri, id: 'u-novo', invitePending: true, permissions: [] });
      const user = userEvent.setup();
      render(<AdminUsers />);
      await screen.findByText('Ana Nutri');

      await user.type(screen.getByLabelText('Nome'), 'Ciclana');
      await user.type(screen.getByLabelText('E-mail'), 'ciclana@ufsc.br');
      await user.click(screen.getByRole('button', { name: 'Nutricionista' }));
      expect(screen.getByText(/Vê só as abas que você marcar/)).toBeTruthy();
      await user.click(screen.getByRole('button', { name: 'Enviar convite' }));

      expect(post).toHaveBeenCalledWith('/auth/users/invite', {
        name: 'Ciclana',
        email: 'ciclana@ufsc.br',
        role: 'nutricionista',
      });
    });
  });
});

// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminMenuManager } from './AdminMenuManager';

// RF01/RF02 — a aba Cardápio: o planejador da semana (testado em
// AdminMenuPlanner.test.tsx) mais o catálogo de pratos e as configurações.

const get = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('./AdminDishes', () => ({ AdminDishes: () => <p>catálogo de pratos</p> }));
vi.mock('./AdminMenuSettings', () => ({ AdminMenuSettings: () => <p>configurações</p> }));

describe('AdminMenuManager', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it('abre no cardápio da semana, sem escolher antes entre "uma refeição" e "semana inteira"', async () => {
    render(<AdminMenuManager />);

    expect(
      screen.getByRole('button', { name: 'Cardápio da semana' }).getAttribute('aria-pressed')
    ).toBe('true');
    expect(await screen.findByLabelText(/^Prato principal — Almoço de /)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Salvar alterações' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Uma refeição' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Semana inteira' })).toBeNull();
  });

  it('o que foi digitado continua lá depois de visitar Pratos e Configurações', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    const main = (await screen.findByLabelText(
      /^Prato principal — Almoço de /
    )) as HTMLInputElement;
    await user.type(main, 'Sopa');

    await user.click(screen.getByRole('button', { name: 'Pratos' }));
    expect(screen.getByText('catálogo de pratos')).toBeTruthy();
    // escondido, não desmontado
    expect(screen.queryByRole('button', { name: 'Salvar alterações' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(screen.getByText('configurações')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Cardápio da semana' }));
    expect((screen.getByLabelText(/^Prato principal — Almoço de /) as HTMLInputElement).value).toBe(
      'Sopa'
    );
    // voltar à tela relê a lista padrão de itens fixos (pode ter mudado em Configurações)
    expect(get.mock.calls.filter(([path]) => path === '/menu/settings')).toHaveLength(2);
  });
});

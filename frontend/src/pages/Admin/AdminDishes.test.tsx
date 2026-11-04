// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dish } from '../../types';
import { AdminDishes } from './AdminDishes';

// RF01/RF02 — aba Pratos: catálogo em que os campos do cardápio escolhem.

const post = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    post: (...args: unknown[]) => post(...args),
    patch: (...args: unknown[]) => patch(...args),
  },
}));

function dish(name: string, overrides: Partial<Dish> = {}): Dish {
  return {
    id: `id-${name}`,
    category: 'carne',
    name,
    lactose: false,
    gluten: false,
    animal_origin: false,
    active: true,
    updated_at: '2026-11-03T12:00:00Z',
    ...overrides,
  };
}

function Harness({ initial }: { initial: Dish[] }) {
  const [dishes, setDishes] = useState(initial);
  return <AdminDishes dishes={dishes} onDishesChange={setDishes} />;
}

describe('AdminDishes', () => {
  beforeEach(() => {
    post.mockReset();
    patch.mockReset();
  });
  afterEach(cleanup);

  it('mostra os pratos por seção, com o que contêm', () => {
    render(
      <Harness
        initial={[
          dish('Frango à parmegiana', { gluten: true }),
          dish('Polenta tradicional', { category: 'guarnicao' }),
          dish('Arroz branco', { category: 'fixo' }),
        ]}
      />
    );

    expect(screen.getByRole('heading', { name: /Fixo/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Carne/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Guarnição/ })).toBeTruthy();
    expect(screen.getByText('Glúten')).toBeTruthy();
    expect(screen.getByText('3 na lista')).toBeTruthy();
  });

  it('cadastra uma guarnição com as marcações do quadro', async () => {
    const user = userEvent.setup();
    post.mockResolvedValue(
      dish('Farofa c/ banana', { category: 'guarnicao', animal_origin: true })
    );
    render(<Harness initial={[]} />);

    await user.click(screen.getByRole('button', { name: 'Guarnição' }));
    await user.type(screen.getByLabelText('Nome do prato'), '  Farofa   c/ banana ');
    await user.click(screen.getByLabelText('Adição de origem animal'));
    await user.click(screen.getByRole('button', { name: 'Cadastrar prato' }));

    expect(post).toHaveBeenCalledWith('/dishes', {
      category: 'guarnicao',
      name: 'Farofa c/ banana',
      lactose: false,
      gluten: false,
      animalOrigin: true,
    });
    expect(await screen.findByText('“Farofa c/ banana” cadastrado em Guarnição.')).toBeTruthy();
    expect(screen.getByText('Farofa c/ banana')).toBeTruthy();
  });

  it('saladas não têm marcações de lácteos/glúten', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[]} />);

    await user.click(screen.getByRole('button', { name: 'Saladas' }));

    expect(screen.queryByLabelText('Contém lácteos')).toBeNull();
  });

  it('cadastrar de novo um prato desativado o traz de volta, sem duplicar na lista', async () => {
    const user = userEvent.setup();
    // o backend reativa a linha que já existia (mesmo id)
    post.mockResolvedValue(dish('Frango xadrez', { gluten: true }));
    render(<Harness initial={[dish('Frango xadrez', { active: false })]} />);

    await user.type(screen.getByLabelText('Nome do prato'), 'Frango xadrez');
    await user.click(screen.getByRole('button', { name: 'Cadastrar prato' }));

    expect(
      await screen.findByText('“Frango xadrez” estava desativado e voltou para a lista de Carne.')
    ).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Desativar Frango xadrez' })).toHaveLength(1);
    expect(screen.getByText('1 na lista')).toBeTruthy();
  });

  it('desativar tira o prato da lista; "mostrar desativados" traz de volta', async () => {
    const user = userEvent.setup();
    patch.mockResolvedValue(dish('Frango xadrez', { active: false }));
    render(<Harness initial={[dish('Frango xadrez'), dish('Toscana assada')]} />);

    await user.click(screen.getByRole('button', { name: 'Desativar Frango xadrez' }));

    expect(patch).toHaveBeenCalledWith('/dishes/id-Frango xadrez', { active: false });
    expect(await screen.findByText('“Frango xadrez” saiu da lista de escolha.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Desativar Frango xadrez' })).toBeNull();

    await user.click(screen.getByLabelText('Mostrar desativados'));
    expect(screen.getByRole('button', { name: 'Reativar Frango xadrez' })).toBeTruthy();
  });

  it('edita o nome e as marcações de um prato', async () => {
    const user = userEvent.setup();
    patch.mockResolvedValue(dish('Lasanha à bolonhesa', { lactose: true, gluten: true }));
    render(<Harness initial={[dish('Lasanha bolonhesa')]} />);

    await user.click(screen.getByRole('button', { name: 'Editar Lasanha bolonhesa' }));
    const nameInput = screen.getByLabelText('Nome — Lasanha bolonhesa');
    await user.clear(nameInput);
    await user.type(nameInput, 'Lasanha à bolonhesa');
    // o formulário de cadastro ao lado tem as mesmas caixas: só as da linha
    const row = within(nameInput.closest('li')!);
    await user.click(row.getByLabelText('Contém lácteos'));
    await user.click(row.getByLabelText('Contém glúten'));
    await user.click(row.getByRole('button', { name: 'Salvar' }));

    expect(patch).toHaveBeenCalledWith('/dishes/id-Lasanha bolonhesa', {
      name: 'Lasanha à bolonhesa',
      lactose: true,
      gluten: true,
      animalOrigin: false,
    });
    expect(await screen.findByText('“Lasanha à bolonhesa” atualizado.')).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Dish } from '../../types';
import { DishPicker } from './DishPicker';

// RF01/RF02 — campo de prato com a lista do catálogo (combobox).

function dish(name: string, overrides: Partial<Dish> = {}): Dish {
  return {
    id: name,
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

const DISHES = [
  dish('Frango assado c/ ervas'),
  dish('Frango à parmegiana', { gluten: true }),
  dish('Lasanha de frango', { lactose: true, gluten: true }),
  dish('Polenta tradicional', { category: 'guarnicao' }),
];

function Harness({ initial = '', onPick }: { initial?: string; onPick?: (d: Dish) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <DishPicker
      category="carne"
      dishes={DISHES}
      aria-label="Prato principal"
      value={value}
      onChange={setValue}
      onPick={(d) => {
        setValue(d.name);
        onPick?.(d);
      }}
    />
  );
}

describe('DishPicker', () => {
  afterEach(cleanup);

  it('ao entrar no campo mostra os pratos da seção, com o que contêm', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole('combobox', { name: 'Prato principal' }));

    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'Frango à parmegianaContém Glúten',
      'Frango assado c/ ervas',
      'Lasanha de frangoContém Lácteos, Glúten',
    ]);
  });

  it('filtra sem acento e escolhe com o clique', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);

    const input = screen.getByRole('combobox', { name: 'Prato principal' });
    await user.type(input, 'parmeg');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.click(screen.getByRole('option', { name: /Frango à parmegiana/ }));

    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ gluten: true }));
    expect((input as HTMLInputElement).value).toBe('Frango à parmegiana');
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });

  it('escolhe pelo teclado: seta para baixo e Enter', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);

    const input = screen.getByRole('combobox', { name: 'Prato principal' });
    await user.type(input, 'frango');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(input.getAttribute('aria-activedescendant')).toBeTruthy();
    await user.keyboard('{Enter}');

    // 1ª seta: 1ª opção (Frango à parmegiana); 2ª seta: a seguinte
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Frango assado c/ ervas' })
    );
  });

  it('nome exato digitado vale como escolha ao sair do campo', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);

    await user.type(screen.getByRole('combobox', { name: 'Prato principal' }), 'lasanha DE frango');
    await user.tab();

    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ lactose: true, gluten: true }));
  });

  it('sair de um campo já preenchido sem digitar não reaplica o catálogo', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness initial="Lasanha de frango" onPick={onPick} />);

    await user.click(screen.getByRole('combobox', { name: 'Prato principal' }));
    await user.tab();

    expect(onPick).not.toHaveBeenCalled();
  });

  it('prato fora da lista: avisa que entra no catálogo ao salvar', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByRole('combobox', { name: 'Prato principal' }), 'Peixe grelhado');

    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('Prato novo: entra na lista ao salvar o cardápio')).toBeTruthy();
  });
});

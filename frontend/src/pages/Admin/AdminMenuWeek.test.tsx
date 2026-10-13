// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDatePtBr, todayISO, weekRange } from '../../lib/dates';
import { addDays } from '../../lib/evaluation';
import type { MenuEntry } from '../../types';
import { AdminMenuWeek } from './AdminMenuWeek';

// RF01/RF02 — cadastro da semana inteira de uma vez (POST /menu/bulk), no
// formato do quadro do RU (prato, guarnição, saladas, sobremesa + sim/não de
// lácteos, glúten e origem animal).

const get = vi.fn();
const post = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
  },
}));

const week = weekRange(todayISO());
const monday = week.days[0];
const mondayLabel = formatDatePtBr(monday);

function entry(overrides: Partial<MenuEntry>): MenuEntry {
  return {
    id: 'e1',
    date: monday,
    meal: 'almoco',
    main_dish: 'Arroz e feijão',
    sides: 'Farofa',
    garnish: 'Macarrão',
    salads: '2 opções',
    dessert: null,
    item_flags: {
      main_dish: { lactose: true, gluten: false },
      garnish: { lactose: false, gluten: true, animal_origin: true },
    },
    fixed_items: null,
    nutrition_info: { calorias: 650 },
    created_by_id: null,
    updated_at: '2026-10-05T12:00:00Z',
    ...overrides,
  };
}

describe('AdminMenuWeek', () => {
  beforeEach(() => {
    get.mockReset();
    localStorage.clear(); // preferência "jantar igual ao almoço" não vaza entre testes
    post.mockReset();
    get.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it('carrega a semana atual e mostra os 7 dias', async () => {
    render(<AdminMenuWeek />);

    expect(await screen.findByText(`${formatDatePtBr(week.from)} a ${formatDatePtBr(week.to)}`));
    expect(get).toHaveBeenCalledWith(`/menu?from=${week.from}&to=${week.to}`);
    // jantar igual ao almoço (padrão): 7 dias × café + almoço
    expect(screen.getAllByPlaceholderText('Prato principal')).toHaveLength(14);
    expect(screen.getAllByText('Jantar: mesmo cardápio do almoço.')).toHaveLength(7);
    expect(
      (screen.getByRole('button', { name: 'Salvar semana' }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it('desligando "jantar igual ao almoço" aparecem as 21 refeições', async () => {
    const user = userEvent.setup();
    render(<AdminMenuWeek />);
    await screen.findAllByPlaceholderText('Prato principal');

    await user.click(screen.getByLabelText('Jantar com o mesmo cardápio do almoço'));

    expect(screen.getAllByPlaceholderText('Prato principal')).toHaveLength(21);
    expect(screen.queryByText('Jantar: mesmo cardápio do almoço.')).toBeNull();
  });

  it('envia só as refeições alteradas, em lote, com as marcações e o jantar igual ao almoço', async () => {
    const sopaSalva = {
      main_dish: 'Sopa',
      garnish: null,
      salads: null,
      sides: null,
      item_flags: { main_dish: { lactose: true, gluten: false } },
    };
    post.mockResolvedValue([
      entry({ ...sopaSalva, meal: 'almoco' }),
      entry({ ...sopaSalva, id: 'e2', meal: 'jantar' }),
    ]);
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(<AdminMenuWeek onSaved={onSaved} />);
    await screen.findAllByPlaceholderText('Prato principal');

    await user.type(screen.getByLabelText(`Prato principal — Almoço de ${mondayLabel}`), 'Sopa');
    // as caixas de sim/não aparecem assim que há prato
    await user.click(screen.getByLabelText('Contém lácteos'));
    expect(screen.getByText('2 refeições alteradas.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Salvar semana' }));

    const sopa = {
      date: monday,
      mainDish: 'Sopa',
      garnish: undefined,
      salads: undefined,
      dessert: undefined,
      sides: undefined,
      itemFlags: { main_dish: { lactose: true, gluten: false } },
      nutritionInfo: undefined,
    };
    expect(post).toHaveBeenCalledWith('/menu/bulk', {
      entries: [
        { ...sopa, meal: 'almoco' },
        { ...sopa, meal: 'jantar' },
      ],
    });
    expect(await screen.findByText('2 refeições salvas.')).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
    expect(screen.getByText('Nenhuma alteração para salvar.')).toBeTruthy();
  });

  it('preenche com o cadastrado e preserva acompanhamentos, marcações e nutrição ao editar', async () => {
    get.mockResolvedValue([entry({})]);
    post.mockResolvedValue([
      entry({ main_dish: 'Feijoada' }),
      entry({ id: 'e2', meal: 'jantar', main_dish: 'Feijoada' }),
    ]);
    const user = userEvent.setup();
    render(<AdminMenuWeek />);

    const main = (await screen.findByLabelText(
      `Prato principal — Almoço de ${mondayLabel}`
    )) as HTMLInputElement;
    expect(main.value).toBe('Arroz e feijão');
    expect(
      (screen.getByLabelText(`Guarnição — Almoço de ${mondayLabel}`) as HTMLInputElement).value
    ).toBe('Macarrão');

    await user.clear(main);
    await user.type(main, 'Feijoada');
    await user.click(screen.getByRole('button', { name: 'Salvar semana' }));

    const feijoada = {
      date: monday,
      mainDish: 'Feijoada',
      garnish: 'Macarrão',
      salads: '2 opções',
      dessert: undefined,
      itemFlags: {
        main_dish: { lactose: true, gluten: false },
        garnish: { lactose: false, gluten: true, animal_origin: true },
      },
    };
    expect(post.mock.calls[0][1]).toEqual({
      entries: [
        // almoço preserva o que já tinha; o jantar (ainda não cadastrado) nasce sem isso
        { ...feijoada, meal: 'almoco', sides: 'Farofa', nutritionInfo: { calorias: 650 } },
        { ...feijoada, meal: 'jantar', sides: undefined, nutritionInfo: undefined },
      ],
    });
  });

  // RF01/RF02 — itens fixos ajustados só numa refeição (sql/016)
  it('ajusta os itens fixos de uma refeição a partir da lista padrão e envia em fixedItems', async () => {
    get.mockImplementation(async (path: string) =>
      path.startsWith('/menu/settings')
        ? { fixedItems: ['Arroz branco', 'Feijão'], nutritionist: '', notice: '' }
        : []
    );
    post.mockResolvedValue([entry({ main_dish: 'Sopa', fixed_items: ['Feijão preto'] })]);
    const user = userEvent.setup();
    render(<AdminMenuWeek />);
    await screen.findAllByPlaceholderText('Prato principal');
    await user.click(screen.getByLabelText('Jantar com o mesmo cardápio do almoço'));

    const label = `Almoço de ${mondayLabel}`;
    // o botão só aparece com prato preenchido
    expect(screen.queryByRole('button', { name: `Ajustar itens fixos — ${label}` })).toBeNull();
    await user.type(screen.getByLabelText(`Prato principal — ${label}`), 'Sopa');
    await user.click(await screen.findByRole('button', { name: `Ajustar itens fixos — ${label}` }));

    const field = screen.getByLabelText(`Itens fixos — ${label}`) as HTMLTextAreaElement;
    expect(field.value).toBe('Arroz branco\nFeijão');
    await user.clear(field);
    await user.type(field, 'Feijão preto');
    await user.click(screen.getByRole('button', { name: 'Salvar semana' }));

    expect(post).toHaveBeenCalledTimes(1);
    const { entries } = post.mock.calls[0][1] as { entries: Record<string, unknown>[] };
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      meal: 'almoco',
      mainDish: 'Sopa',
      fixedItems: ['Feijão preto'],
    });
    expect(await screen.findByText('1 refeição salva.')).toBeTruthy();
  });

  it('refeição já com itens fixos próprios aparece com o campo preenchido e "Voltar ao padrão" limpa', async () => {
    get.mockResolvedValue([entry({ fixed_items: ['Feijão preto'] })]);
    const user = userEvent.setup();
    render(<AdminMenuWeek />);

    const label = `Almoço de ${mondayLabel}`;
    const field = (await screen.findByLabelText(`Itens fixos — ${label}`)) as HTMLTextAreaElement;
    expect(field.value).toBe('Feijão preto');
    // com "jantar igual ao almoço" o jantar (não cadastrado) já contaria como alterado
    await user.click(screen.getByLabelText('Jantar com o mesmo cardápio do almoço'));
    expect(screen.getByText('Nenhuma alteração para salvar.')).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: `Voltar aos itens fixos padrão — ${label}` })
    );

    expect(screen.queryByLabelText(`Itens fixos — ${label}`)).toBeNull();
    expect(screen.getByText('1 refeição alterada.')).toBeTruthy();
  });

  it('copia a semana anterior só para as refeições vazias', async () => {
    const previous = weekRange(addDays(week.from, -7));
    get.mockImplementation(async (path: string) =>
      path.includes(`from=${previous.from}`)
        ? [
            entry({ date: previous.days[0], meal: 'almoco', main_dish: 'Frango' }),
            entry({ date: previous.days[2], meal: 'cafe', main_dish: 'Pão', garnish: null }),
          ]
        : [entry({ meal: 'almoco', main_dish: 'Já cadastrado' })]
    );
    const user = userEvent.setup();
    render(<AdminMenuWeek />);
    await screen.findByDisplayValue('Já cadastrado');

    await user.click(screen.getByRole('button', { name: 'Copiar semana anterior' }));

    expect(await screen.findByText(/1 refeição preenchida com a semana anterior/)).toBeTruthy();
    expect(
      (screen.getByLabelText(`Prato principal — Almoço de ${mondayLabel}`) as HTMLInputElement)
        .value
    ).toBe('Já cadastrado');
    expect(
      (
        screen.getByLabelText(
          `Prato principal — Café da manhã de ${formatDatePtBr(week.days[2])}`
        ) as HTMLInputElement
      ).value
    ).toBe('Pão');
  });
});

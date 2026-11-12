// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDatePtBr, formatWeekdayLong, todayISO, weekRange } from '../../lib/dates';
import { addDays } from '../../lib/evaluation';
import type { MenuEntry } from '../../types';
import { AdminMenuPlanner } from './AdminMenuPlanner';

// RF01/RF02 — o cardápio numa tela só: a semana no navegador de dias, o dia
// escolhido com as três refeições e tudo salvo em lote (POST /menu/bulk), no
// formato do quadro do RU (prato, guarnição, saladas, sobremesa + sim/não de
// lácteos, glúten e origem animal).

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

const week = weekRange(todayISO());
const monday = week.days[0];
const tuesday = week.days[1];
const mondayLabel = formatDatePtBr(monday);
// toggle "jantar igual ao almoço" de um dia
const mirrorOf = (date: string) => `Jantar igual ao almoço — ${formatDatePtBr(date)}`;
const mainOf = (meal: string, date: string) =>
  `Prato principal — ${meal} de ${formatDatePtBr(date)}`;
const dayButton = (date: string) =>
  screen.getByRole('button', {
    name: new RegExp(`^${formatWeekdayLong(date)}, ${formatDatePtBr(date)}`),
  });
const saveButton = () =>
  screen.getByRole('button', { name: 'Salvar alterações' }) as HTMLButtonElement;

// abre a tela já carregada na segunda-feira da semana atual
async function openMonday(user: UserEvent) {
  await screen.findByLabelText(/^Prato principal — Almoço de /);
  await user.click(dayButton(monday));
}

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

describe('AdminMenuPlanner', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    del.mockReset();
    get.mockResolvedValue([]);
    del.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it('carrega a semana atual, lista os 7 dias e abre o dia de hoje', async () => {
    render(<AdminMenuPlanner />);

    expect(await screen.findByText(`${formatDatePtBr(week.from)} a ${formatDatePtBr(week.to)}`));
    expect(get).toHaveBeenCalledWith(`/menu?from=${week.from}&to=${week.to}`);

    const nav = screen.getByRole('navigation', { name: 'Dias da semana' });
    expect(within(nav).getAllByRole('button')).toHaveLength(7);
    expect(dayButton(todayISO()).getAttribute('aria-current')).toBe('true');

    // dia vazio: café e almoço para preencher; o jantar segue o almoço
    expect(await screen.findByLabelText(mainOf('Café da manhã', todayISO()))).toBeTruthy();
    expect(screen.getByLabelText(mainOf('Almoço', todayISO()))).toBeTruthy();
    expect(screen.queryByLabelText(mainOf('Jantar', todayISO()))).toBeNull();
    expect((screen.getByLabelText(mirrorOf(todayISO())) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/0 de 21 refeições no ar/)).toBeTruthy();
    expect(screen.getByText('Nenhuma alteração para salvar.')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it('o navegador de dias mostra o que já está cadastrado em cada dia', async () => {
    get.mockResolvedValue([
      entry({ main_dish: 'Frango' }),
      entry({ id: 'e2', meal: 'jantar', main_dish: 'Frango' }),
    ]);
    render(<AdminMenuPlanner />);
    await screen.findByText(/2 de 21 refeições no ar/);

    expect(dayButton(monday).getAttribute('aria-label')).toContain('2 de 3 refeições');
    expect(within(dayButton(monday)).getAllByText('Frango')).toHaveLength(2);
    expect(dayButton(tuesday).getAttribute('aria-label')).toContain('0 de 3 refeições');
  });

  it('desligando "jantar igual ao almoço" o jantar do dia aparece para preencher', async () => {
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await openMonday(user);

    await user.click(screen.getByLabelText(mirrorOf(monday)));
    expect(screen.getByLabelText(mainOf('Jantar', monday))).toBeTruthy();
    expect(screen.queryByText(/Jantar: mesmo cardápio do almoço/)).toBeNull();

    // religando, o jantar volta a seguir o almoço
    await user.click(screen.getByLabelText(mirrorOf(monday)));
    expect(screen.queryByLabelText(mainOf('Jantar', monday))).toBeNull();
    expect(screen.getByText(/Jantar: mesmo cardápio do almoço/)).toBeTruthy();
  });

  it('o interruptor da semana toda liga/desliga todos os dias e reflete o estado deles', async () => {
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await openMonday(user);

    const all = screen.getByLabelText('Jantar igual ao almoço na semana toda') as HTMLInputElement;
    expect(all.checked).toBe(true);
    expect(all.getAttribute('role')).toBe('switch');

    // desligando um dia, o da semana deixa de estar ligado
    await user.click(screen.getByLabelText(mirrorOf(monday)));
    expect(all.checked).toBe(false);

    // ligando a semana toda, o dia volta a seguir o almoço
    await user.click(all);
    expect((screen.getByLabelText(mirrorOf(monday)) as HTMLInputElement).checked).toBe(true);

    // desligando a semana toda, o jantar aparece em todos os dias
    await user.click(all);
    for (const date of [monday, tuesday]) {
      await user.click(dayButton(date));
      expect((screen.getByLabelText(mirrorOf(date)) as HTMLInputElement).checked).toBe(false);
      expect(screen.getByLabelText(mainOf('Jantar', date))).toBeTruthy();
    }
  });

  it('abre mostrando o que está no ar: jantar diferente (ou faltando) fica à mostra, sem alteração pendente', async () => {
    const wednesday = week.days[2];
    get.mockResolvedValue([
      entry({ meal: 'almoco', main_dish: 'Frango' }),
      entry({ id: 'e2', meal: 'jantar', main_dish: 'Sopa', garnish: null }),
      // terça: jantar igual ao almoço -> toggle ligado
      entry({ id: 'e3', date: tuesday, meal: 'almoco', main_dish: 'Peixe' }),
      entry({ id: 'e4', date: tuesday, meal: 'jantar', main_dish: 'Peixe' }),
      // quarta: almoço cadastrado, jantar ainda não
      entry({ id: 'e5', date: wednesday, meal: 'almoco', main_dish: 'Carne' }),
    ]);
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await screen.findByText(/5 de 21 refeições no ar/);

    await user.click(dayButton(monday));
    expect((screen.getByLabelText(mirrorOf(monday)) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(mainOf('Jantar', monday)) as HTMLInputElement).value).toBe(
      'Sopa'
    );

    await user.click(dayButton(tuesday));
    expect((screen.getByLabelText(mirrorOf(tuesday)) as HTMLInputElement).checked).toBe(true);

    await user.click(dayButton(wednesday));
    expect((screen.getByLabelText(mirrorOf(wednesday)) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(mainOf('Jantar', wednesday)) as HTMLInputElement).value).toBe('');

    expect(screen.getByText('Nenhuma alteração para salvar.')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it('salva num lote só o que mudou — em mais de um dia, com as marcações e o jantar igual ao almoço', async () => {
    const sopaSalva = {
      main_dish: 'Sopa',
      garnish: null,
      salads: null,
      sides: null,
      nutrition_info: null,
      item_flags: { main_dish: { lactose: true, gluten: false } },
    };
    post.mockResolvedValue([
      entry({ ...sopaSalva, meal: 'almoco' }),
      entry({ ...sopaSalva, id: 'e2', meal: 'jantar' }),
      entry({ ...sopaSalva, id: 'e3', date: tuesday, meal: 'cafe', main_dish: 'Pão' }),
    ]);
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(<AdminMenuPlanner onSaved={onSaved} />);
    await openMonday(user);

    await user.type(screen.getByLabelText(mainOf('Almoço', monday)), 'Sopa');
    // as caixas de sim/não aparecem assim que há prato
    await user.click(screen.getByLabelText('Contém lácteos'));
    expect(screen.getByText('2 refeições alteradas.')).toBeTruthy();
    expect(dayButton(monday).getAttribute('aria-label')).toContain('com alterações não salvas');

    // outro dia da mesma semana: o que foi digitado na segunda continua no rascunho
    await user.click(dayButton(tuesday));
    await user.type(screen.getByLabelText(mainOf('Café da manhã', tuesday)), 'Pão');
    expect(screen.getByText('3 refeições alteradas.')).toBeTruthy();
    await user.click(saveButton());

    const sopa = {
      date: monday,
      mainDish: 'Sopa',
      garnish: undefined,
      salads: undefined,
      dessert: undefined,
      sides: undefined,
      itemFlags: { main_dish: { lactose: true, gluten: false } },
      fixedItems: undefined,
      nutritionInfo: undefined,
    };
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/menu/bulk', {
      entries: [
        { ...sopa, meal: 'almoco' },
        { ...sopa, meal: 'jantar' },
        {
          ...sopa,
          date: tuesday,
          meal: 'cafe',
          mainDish: 'Pão',
          itemFlags: { main_dish: { lactose: false, gluten: false } },
        },
      ],
    });
    expect(await screen.findByText(/3 refeições salvas/)).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
    expect(screen.getByText('Nenhuma alteração para salvar.')).toBeTruthy();
    expect(screen.getByText(/3 de 21 refeições no ar/)).toBeTruthy();
  });

  it('abre a refeição cadastrada com tudo preenchido e reenvia acompanhamentos e nutrição ao editar', async () => {
    get.mockResolvedValue([entry({})]);
    post.mockResolvedValue([entry({ main_dish: 'Feijoada' })]);
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await screen.findByText(/1 de 21 refeições no ar/);
    await user.click(dayButton(monday));

    const lunch = screen.getByRole('region', { name: `Almoço de ${mondayLabel}` });
    const main = within(lunch).getByLabelText(mainOf('Almoço', monday)) as HTMLInputElement;
    expect(main.value).toBe('Arroz e feijão');
    expect(
      (screen.getByLabelText(`Guarnição — Almoço de ${mondayLabel}`) as HTMLInputElement).value
    ).toBe('Macarrão');
    expect((within(lunch).getByLabelText('Outros acompanhamentos') as HTMLInputElement).value).toBe(
      'Farofa'
    );
    expect((within(lunch).getByLabelText('Calorias (kcal)') as HTMLInputElement).value).toBe('650');
    expect(within(lunch).getByText('No cardápio')).toBeTruthy();

    await user.clear(main);
    await user.type(main, 'Feijoada');
    expect(within(lunch).getByText('Não salvo')).toBeTruthy();
    await user.click(saveButton());

    expect(post.mock.calls[0][1]).toEqual({
      entries: [
        {
          date: monday,
          meal: 'almoco',
          mainDish: 'Feijoada',
          garnish: 'Macarrão',
          salads: '2 opções',
          dessert: undefined,
          sides: 'Farofa',
          itemFlags: {
            main_dish: { lactose: true, gluten: false },
            garnish: { lactose: false, gluten: true, animal_origin: true },
          },
          fixedItems: undefined,
          nutritionInfo: { calorias: 650 },
        },
      ],
    });
  });

  it('envia calorias, macros e alérgenos convertidos para o formato do backend', async () => {
    post.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await openMonday(user);
    await user.click(screen.getByLabelText(mirrorOf(monday)));

    const lunch = screen.getByRole('region', { name: `Almoço de ${mondayLabel}` });
    await user.type(within(lunch).getByLabelText(mainOf('Almoço', monday)), 'Frango grelhado');
    await user.type(within(lunch).getByLabelText('Outros acompanhamentos'), 'Farofa');
    await user.type(within(lunch).getByLabelText('Calorias (kcal)'), '650');
    await user.type(within(lunch).getByLabelText('Proteínas (g)'), '30.5');
    await user.type(within(lunch).getByLabelText('Alérgenos'), 'glúten, leite; ovos');
    await user.click(saveButton());

    const { entries } = post.mock.calls[0][1] as { entries: Record<string, unknown>[] };
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      mainDish: 'Frango grelhado',
      sides: 'Farofa',
      nutritionInfo: { calorias: 650, proteinas: 30.5, alergenos: ['glúten', 'leite', 'ovos'] },
    });
    // muita digitação simulada: passa do limite padrão de 5 s em máquina lenta
  }, 20_000);

  it('valor nutricional negativo é recusado apontando a refeição e o campo, sem chamar a API', async () => {
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await openMonday(user);

    const lunch = screen.getByRole('region', { name: `Almoço de ${mondayLabel}` });
    await user.type(within(lunch).getByLabelText(mainOf('Almoço', monday)), 'Frango grelhado');
    await user.type(within(lunch).getByLabelText('Calorias (kcal)'), '-5');
    // erro num dia que não está aberto: salvar volta para ele
    await user.click(dayButton(tuesday));
    await user.click(saveButton());

    expect(
      await screen.findByText(
        `Almoço de ${mondayLabel}: Calorias: informe um número maior ou igual a zero.`
      )
    ).toBeTruthy();
    expect(dayButton(monday).getAttribute('aria-current')).toBe('true');
    expect(post).not.toHaveBeenCalled();
  });

  it('refeição sem prato principal não é enviada: avisa qual é', async () => {
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await openMonday(user);

    await user.type(screen.getByLabelText(`Guarnição — Café da manhã de ${mondayLabel}`), 'Pão');
    await user.click(saveButton());

    expect(
      await screen.findByText(`Café da manhã de ${mondayLabel}: informe o prato principal.`)
    ).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('"Descartar" volta ao que está cadastrado', async () => {
    get.mockResolvedValue([entry({ main_dish: 'Frango' })]);
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await screen.findByText(/1 de 21 refeições no ar/);
    await user.click(dayButton(monday));

    const main = screen.getByLabelText(mainOf('Almoço', monday)) as HTMLInputElement;
    await user.type(main, ' assado');
    expect(screen.getByText('1 refeição alterada.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Descartar' }));

    expect((screen.getByLabelText(mainOf('Almoço', monday)) as HTMLInputElement).value).toBe(
      'Frango'
    );
    expect(screen.getByText('Nenhuma alteração para salvar.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Descartar' })).toBeNull();
  });

  it('remove uma refeição cadastrada depois de confirmar', async () => {
    get.mockResolvedValue([entry({ main_dish: 'Frango' })]);
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(<AdminMenuPlanner onSaved={onSaved} />);
    await screen.findByText(/1 de 21 refeições no ar/);
    await user.click(dayButton(monday));

    // só refeição cadastrada tem "Remover"
    expect(
      screen.queryByRole('button', { name: `Remover Café da manhã de ${mondayLabel}` })
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: `Remover Almoço de ${mondayLabel}` }));
    expect(del).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog', { name: 'Remover do cardápio?' });
    expect(within(dialog).getByText('Frango')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));

    expect(del).toHaveBeenCalledWith('/menu/e1');
    expect(await screen.findByText(`Almoço de ${mondayLabel} saiu do cardápio.`)).toBeTruthy();
    expect((screen.getByLabelText(mainOf('Almoço', monday)) as HTMLInputElement).value).toBe('');
    expect(screen.getByText(/0 de 21 refeições no ar/)).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
  });

  it('mudar de semana com alteração não salva pede confirmação', async () => {
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await openMonday(user);
    await user.type(screen.getByLabelText(mainOf('Almoço', monday)), 'Sopa');

    await user.click(screen.getByRole('button', { name: 'Próxima semana' }));
    const dialog = screen.getByRole('dialog', { name: 'Sair desta semana sem salvar?' });

    // "continuar editando" fica na semana, com o que foi digitado
    await user.click(within(dialog).getByRole('button', { name: 'Continuar editando' }));
    expect((screen.getByLabelText(mainOf('Almoço', monday)) as HTMLInputElement).value).toBe(
      'Sopa'
    );

    await user.click(screen.getByRole('button', { name: 'Próxima semana' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Descartar e sair' })
    );

    const next = weekRange(addDays(monday, 7));
    expect(
      await screen.findByText(`${formatDatePtBr(next.from)} a ${formatDatePtBr(next.to)}`)
    ).toBeTruthy();
    expect(get).toHaveBeenCalledWith(`/menu?from=${next.from}&to=${next.to}`);
    expect(await screen.findByText('Nenhuma alteração para salvar.')).toBeTruthy();
  });

  it('sem alteração pendente, troca de semana direto e "Próximo dia" atravessa para a semana seguinte', async () => {
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await screen.findByLabelText(/^Prato principal — Almoço de /);
    await user.click(dayButton(week.days[6]));

    await user.click(screen.getByRole('button', { name: /Próximo dia/ }));

    const nextMonday = addDays(week.days[6], 1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByLabelText(mainOf('Almoço', nextMonday))).toBeTruthy();
    expect(dayButton(nextMonday).getAttribute('aria-current')).toBe('true');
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
    render(<AdminMenuPlanner />);
    await openMonday(user);
    await user.click(screen.getByLabelText(mirrorOf(monday)));

    const label = `Almoço de ${mondayLabel}`;
    // os itens fixos aparecem ao escolher o prato, já marcados com a lista padrão
    expect(screen.queryByRole('button', { name: `Mudar itens fixos — ${label}` })).toBeNull();
    await user.type(screen.getByLabelText(`Prato principal — ${label}`), 'Sopa');
    await user.click(await screen.findByRole('button', { name: `Mudar itens fixos — ${label}` }));
    const group = await screen.findByRole('group', { name: `Itens fixos — ${label}` });
    expect(
      within(group)
        .getAllByRole('button', { pressed: true })
        .map((b) => b.textContent)
    ).toEqual(['Arroz branco', 'Feijão']);

    await user.click(within(group).getByRole('button', { name: 'Arroz branco' }));
    await user.click(within(group).getByRole('button', { name: 'Feijão' }));
    await user.type(screen.getByLabelText(`Outro item fixo — ${label}`), 'Feijão preto{enter}');
    expect(screen.getByText('Só nesta refeição')).toBeTruthy();
    await user.click(saveButton());

    expect(post).toHaveBeenCalledTimes(1);
    const { entries } = post.mock.calls[0][1] as { entries: Record<string, unknown>[] };
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      meal: 'almoco',
      mainDish: 'Sopa',
      fixedItems: ['Feijão preto'],
    });
    expect(await screen.findByText(/1 refeição salva/)).toBeTruthy();
  });

  it('refeição já com itens fixos próprios aparece com eles marcados e "Voltar ao padrão" volta à lista padrão', async () => {
    get.mockImplementation(async (path: string) =>
      path.startsWith('/menu/settings')
        ? { fixedItems: ['Arroz branco', 'Feijão'], nutritionist: '', notice: '' }
        : path.startsWith('/menu?')
          ? [entry({ fixed_items: ['Feijão preto'] })]
          : []
    );
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await screen.findByText(/1 de 21 refeições no ar/);
    await user.click(dayButton(monday));

    const label = `Almoço de ${mondayLabel}`;
    await user.click(await screen.findByRole('button', { name: `Mudar itens fixos — ${label}` }));
    const group = await screen.findByRole('group', { name: `Itens fixos — ${label}` });
    await within(group).findByRole('button', { name: 'Arroz branco', pressed: false });
    expect(
      within(group)
        .getAllByRole('button', { pressed: true })
        .map((b) => b.textContent)
    ).toEqual(['Feijão preto']);
    expect(screen.getByText('Nenhuma alteração para salvar.')).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: `Voltar aos itens fixos padrão — ${label}` })
    );

    expect(
      within(group)
        .getAllByRole('button', { pressed: true })
        .map((b) => b.textContent)
    ).toEqual(['Arroz branco', 'Feijão']);
    expect(screen.getByText('1 refeição alterada.')).toBeTruthy();
  });

  it('escolher o prato na lista do catálogo marca lácteos, glúten e origem animal', async () => {
    const dish = (name: string, category: string, flags: Record<string, boolean>) => ({
      id: name,
      category,
      name,
      lactose: false,
      gluten: false,
      animal_origin: false,
      active: true,
      updated_at: '2026-11-03T12:00:00Z',
      ...flags,
    });
    post.mockResolvedValue([]);
    const user = userEvent.setup();
    render(
      <AdminMenuPlanner
        dishes={
          [
            dish('Lasanha à bolonhesa', 'carne', { lactose: true, gluten: true }),
            dish('Farofa c/ banana', 'guarnicao', { animal_origin: true }),
          ] as never
        }
      />
    );
    await openMonday(user);
    await user.click(screen.getByLabelText(mirrorOf(monday)));

    await user.type(screen.getByLabelText(mainOf('Almoço', monday)), 'bolonh');
    await user.click(await screen.findByRole('option', { name: /Lasanha à bolonhesa/ }));
    await user.type(screen.getByLabelText(`Guarnição — Almoço de ${mondayLabel}`), 'farofa');
    await user.click(await screen.findByRole('option', { name: /Farofa c\/ banana/ }));
    await user.click(saveButton());

    const { entries } = post.mock.calls[0][1] as { entries: Record<string, unknown>[] };
    expect(entries[0]).toMatchObject({
      mainDish: 'Lasanha à bolonhesa',
      garnish: 'Farofa c/ banana',
      itemFlags: {
        main_dish: { lactose: true, gluten: true },
        garnish: { lactose: false, gluten: false, animal_origin: true },
      },
    });
  });

  it('copia a semana anterior só para as refeições vazias', async () => {
    const previous = weekRange(addDays(week.from, -7));
    get.mockImplementation(async (path: string) =>
      path.includes(`from=${previous.from}`)
        ? [
            entry({ date: previous.days[0], meal: 'almoco', main_dish: 'Frango' }),
            entry({ date: previous.days[2], meal: 'cafe', main_dish: 'Pão', garnish: null }),
          ]
        : path.startsWith('/menu?')
          ? [entry({ meal: 'almoco', main_dish: 'Já cadastrado' })]
          : []
    );
    const user = userEvent.setup();
    render(<AdminMenuPlanner />);
    await screen.findByText(/1 de 21 refeições no ar/);

    await user.click(screen.getByRole('button', { name: 'Copiar semana anterior' }));

    expect(await screen.findByText(/1 refeição preenchida com a semana anterior/)).toBeTruthy();
    await user.click(dayButton(monday));
    expect((screen.getByLabelText(mainOf('Almoço', monday)) as HTMLInputElement).value).toBe(
      'Já cadastrado'
    );
    await user.click(dayButton(week.days[2]));
    expect(
      (screen.getByLabelText(mainOf('Café da manhã', week.days[2])) as HTMLInputElement).value
    ).toBe('Pão');
    expect(screen.getByText('1 refeição alterada.')).toBeTruthy();
  });
});

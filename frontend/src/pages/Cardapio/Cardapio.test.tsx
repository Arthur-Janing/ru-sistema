// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import { todayISO } from '../../lib/dates';
import type { MenuEntry, MenuSettings } from '../../types';
import { CardapioPage } from '.';

// RF03/RF04 — consulta pública do cardápio no formato do quadro do RU:
// itens fixos, prato principal, guarnição, saladas, sobremesa, com
// lácteos/glúten/origem animal por item, nutricionista e aviso.

const get = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args) },
}));

const settings: MenuSettings = {
  fixedItems: ['Arroz branco', 'Feijão', 'Proteína vegetal'],
  nutritionist: 'Cristine Arcaro CRN 12532P',
  notice: 'Cardápio sujeito a alteração.',
};

function entry(overrides: Partial<MenuEntry>): MenuEntry {
  return {
    id: 'e1',
    date: todayISO(),
    meal: 'almoco',
    main_dish: 'Arroz e feijão',
    sides: null,
    garnish: null,
    salads: null,
    dessert: null,
    item_flags: null,
    fixed_items: null,
    nutrition_info: null,
    created_by_id: null,
    updated_at: '2026-09-10T12:00:00Z',
    ...overrides,
  };
}

// /menu/settings devolve as configurações; /menu?from=... devolve as entradas
function mockMenu(entries: MenuEntry[] | Error) {
  get.mockImplementation(async (path: string) => {
    if (path.startsWith('/menu/settings')) return settings;
    if (entries instanceof Error) throw entries;
    return entries;
  });
}

describe('CardapioPage', () => {
  beforeEach(() => {
    get.mockReset();
    localStorage.clear();
  });
  afterEach(cleanup);

  it('mostra prato, acompanhamento e sobremesa do dia', async () => {
    mockMenu([entry({ sides: 'Farofa', dessert: 'Banana' })]);
    render(<CardapioPage />);

    expect(await screen.findByText('Arroz e feijão')).toBeTruthy();
    expect(screen.getByText('Farofa')).toBeTruthy();
    expect(screen.getByText('Sobremesa')).toBeTruthy();
    expect(screen.getByText('Banana')).toBeTruthy();
  });

  it('mostra o quadro completo: fixo, guarnição, saladas e sim/não de lácteos, glúten e origem animal', async () => {
    mockMenu([
      entry({
        main_dish: 'Strogonoff de frango',
        garnish: 'Macarrão ao molho pesto',
        salads: '2 opções',
        item_flags: {
          main_dish: { lactose: true, gluten: false },
          garnish: { lactose: false, gluten: true, animal_origin: true },
        },
      }),
    ]);
    render(<CardapioPage />);

    const card = (await screen.findByText('Strogonoff de frango')).closest(
      '.meal-card'
    ) as HTMLElement;
    expect(within(card).getByText('Arroz branco · Feijão · Proteína vegetal')).toBeTruthy();
    expect(within(card).getByText('Macarrão ao molho pesto')).toBeTruthy();
    expect(within(card).getByText('2 opções')).toBeTruthy();

    const [mainChips, garnishChips] = within(card).getAllByRole('list', {
      name: /lácteos, glúten e origem animal/i,
    });
    expect(within(mainChips).getByText('Lácteos: sim')).toBeTruthy();
    expect(within(mainChips).getByText('Glúten: não')).toBeTruthy();
    expect(within(garnishChips).getByText('Glúten: sim')).toBeTruthy();
    expect(within(garnishChips).getByText('Origem animal: sim')).toBeTruthy();

    // aviso e nutricionista responsável no topo
    expect(
      screen.getByText(
        'Cardápio sujeito a alteração. · Nutricionista responsável: Cristine Arcaro CRN 12532P'
      )
    ).toBeTruthy();
  });

  // RF03 — a refeição pode trazer a própria lista de itens fixos (sql/016)
  it('refeição com itens fixos próprios mostra a lista dela, não a padrão', async () => {
    mockMenu([entry({ fixed_items: ['Arroz branco', 'Feijão preto'] })]);
    render(<CardapioPage />);

    const card = (await screen.findByText('Arroz e feijão')).closest('.meal-card') as HTMLElement;
    expect(within(card).getByText('Arroz branco · Feijão preto')).toBeTruthy();
    expect(within(card).queryByText(/Proteína vegetal/)).toBeNull();
  });

  it('refeição com lista de itens fixos vazia não mostra o bloco "Fixo"', async () => {
    mockMenu([entry({ meal: 'cafe', main_dish: 'Pão com ovos', fixed_items: [] })]);
    render(<CardapioPage />);

    const card = (await screen.findByText('Pão com ovos')).closest('.meal-card') as HTMLElement;
    expect(within(card).queryByText('Fixo')).toBeNull();
    expect(within(card).queryByText(/Arroz branco/)).toBeNull();
  });

  it('entrada antiga sem as marcações não mostra chips nem bloco de guarnição', async () => {
    mockMenu([entry({})]);
    render(<CardapioPage />);

    await screen.findByText('Arroz e feijão');
    expect(screen.queryByRole('list', { name: /lácteos/i })).toBeNull();
    expect(screen.queryByText('Guarnição')).toBeNull();
  });

  it('mostra o resumo nutricional e os alérgenos quando informados', async () => {
    mockMenu([
      entry({
        nutrition_info: {
          calorias: 650,
          proteinas: 30.5,
          carboidratos: 80,
          gorduras: 20,
          alergenos: ['glúten', 'leite'],
        },
      }),
    ]);
    render(<CardapioPage />);

    expect(await screen.findByText('650 kcal · P 30,5 g · C 80 g · G 20 g')).toBeTruthy();
    expect(screen.getByText('Alérgenos: glúten, leite')).toBeTruthy();
  });

  it('não mostra nada de nutrição quando a refeição não tem esses dados', async () => {
    mockMenu([entry({ nutrition_info: null })]);
    render(<CardapioPage />);

    await screen.findByText('Arroz e feijão');
    expect(screen.queryByText(/kcal/)).toBeNull();
    expect(screen.queryByText(/Alérgenos/)).toBeNull();
  });

  it('sem entrada para a refeição mostra "Cardápio não divulgado"', async () => {
    mockMenu([entry({ meal: 'almoco' })]);
    render(<CardapioPage />);

    await screen.findByText('Arroz e feijão');
    expect(screen.getAllByText(/Cardápio não divulgado/)).toHaveLength(2); // café e jantar
  });

  it('mostra o café da manhã como terceira refeição do dia', async () => {
    mockMenu([entry({ meal: 'cafe', main_dish: 'Pão com manteiga e café' })]);
    render(<CardapioPage />);

    expect(await screen.findByText('Pão com manteiga e café')).toBeTruthy();
    expect(screen.getByText('Café da manhã')).toBeTruthy();
    expect(screen.getAllByText(/Cardápio não divulgado/)).toHaveLength(2); // almoço e jantar
  });

  it('erro da API aparece na tela', async () => {
    mockMenu(new ApiError('Não foi possível consultar o cardápio', 500));
    render(<CardapioPage />);

    expect(await screen.findByText('Não foi possível consultar o cardápio')).toBeTruthy();
  });

  // RF03 — sem rede, mostra a última semana guardada no aparelho
  it('sem resposta da API mostra o cardápio visto por último, avisando de quando é', async () => {
    mockMenu([entry({ main_dish: 'Feijoada' })]);
    const first = render(<CardapioPage />);
    await screen.findByText('Feijoada');
    first.unmount();

    get.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<CardapioPage />);

    expect(await screen.findByText('Feijoada')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(
      /Sem conexão com o servidor\. Mostrando o cardápio visto por último em \d{2}\/\d{2} às \d{2}:\d{2}\./
    );
    // itens fixos e nutricionista também vêm do cache
    expect(screen.getByText(/Arroz branco · Feijão/)).toBeTruthy();
    expect(screen.getByText(/Nutricionista responsável/)).toBeTruthy();
    expect(screen.queryByText(/Não foi possível/)).toBeNull();
  });

  // RF03/RF04 — semana inteira no formato do PDF do RU: dias nas colunas,
  // seções (Fixo, Carne, Guarnição...) nas linhas, uma refeição por vez
  describe('quadro da semana', () => {
    async function openWeek() {
      render(<CardapioPage />);
      await screen.findAllByText(/Cardápio não divulgado|Arroz e feijão/);
      fireEvent.click(screen.getByRole('button', { name: /^Semana$/ }));
      return screen.getByRole('table');
    }

    it('mostra os 7 dias nas colunas e as seções do quadro nas linhas', async () => {
      mockMenu([
        entry({
          main_dish: 'Frango assado c/ ervas',
          garnish: 'Macarrão ao pesto',
          salads: '2 opções',
          dessert: '1 opção',
          item_flags: {
            main_dish: { lactose: false, gluten: false },
            garnish: { lactose: false, gluten: true, animal_origin: true },
          },
        }),
      ]);
      const table = await openWeek();

      const headers = within(table).getAllByRole('columnheader');
      expect(headers).toHaveLength(8); // canto + segunda a domingo
      expect(headers[1].textContent).toMatch(/^Segunda/);
      expect(headers[7].textContent).toMatch(/Domingo/);

      const rowHeaders = within(table)
        .getAllByRole('rowheader')
        .map((th) => th.textContent);
      expect(rowHeaders).toEqual(['Fixo', 'Carne', 'Guarnição', 'Saladas', 'Sobremesa']);

      expect(within(table).getByText('Frango assado c/ ervas')).toBeTruthy();
      expect(within(table).getByText('Macarrão ao pesto')).toBeTruthy();
      expect(within(table).getByText('Origem animal: sim')).toBeTruthy();
      // itens fixos padrão, um por linha
      expect(within(table).getByText('Proteína vegetal')).toBeTruthy();
      // os outros 6 dias sem almoço divulgado
      expect(within(table).getAllByText('Não divulgado')).toHaveLength(6);
    });

    it('troca a refeição do quadro e esconde linhas vazias a semana toda', async () => {
      mockMenu([
        entry({ meal: 'almoco', main_dish: 'Feijoada' }),
        entry({ id: 'e2', meal: 'jantar', main_dish: 'Sopa de legumes', fixed_items: [] }),
      ]);
      const table = await openWeek();
      expect(within(table).getByText('Feijoada')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /^Jantar$/ }));
      const dinner = screen.getByRole('table');
      expect(within(dinner).getByText('Sopa de legumes')).toBeTruthy();
      expect(within(dinner).queryByText('Feijoada')).toBeNull();
      // jantar sem fixo, guarnição, saladas nem sobremesa: só a linha do prato
      expect(
        within(dinner)
          .getAllByRole('rowheader')
          .map((th) => th.textContent)
      ).toEqual(['Carne']);
    });

    it('tocar num dia abre o quadro completo daquele dia', async () => {
      mockMenu([entry({ main_dish: 'Feijoada' })]);
      const table = await openWeek();

      fireEvent.click(within(table).getAllByRole('button')[0]); // segunda-feira
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.getByRole('heading', { level: 2 }).textContent).toMatch(/^Segunda/);
    });
  });

  // RNF Usabilidade — no celular a semana é uma lista de dias (um cartão por
  // dia, na vertical) em vez da tabela que rolava para o lado
  describe('semana no celular', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === '(max-width: 719px)',
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    async function openWeek() {
      render(<CardapioPage />);
      await screen.findAllByText(/Cardápio não divulgado|Frango assado/);
      fireEvent.click(screen.getByRole('button', { name: /^Semana$/ }));
      return screen
        .getAllByRole('listitem')
        .filter((li) => li.className.includes('week-list__day'));
    }

    it('lista os 7 dias com a refeição inteira e os itens fixos uma vez só', async () => {
      mockMenu([
        entry({
          main_dish: 'Frango assado c/ ervas',
          garnish: 'Macarrão ao pesto',
          salads: '2 opções',
          dessert: '1 opção',
          item_flags: {
            main_dish: { lactose: false, gluten: false },
            garnish: { lactose: false, gluten: true, animal_origin: true },
          },
        }),
      ]);
      const days = await openWeek();

      expect(screen.queryByRole('table')).toBeNull();
      expect(days).toHaveLength(7);

      const today = days.find((li) => li.getAttribute('aria-current') === 'date')!;
      expect(within(today).getByText('Frango assado c/ ervas')).toBeTruthy();
      expect(within(today).getByText('Macarrão ao pesto')).toBeTruthy();
      expect(within(today).getByText('2 opções')).toBeTruthy();
      expect(within(today).getByText('1 opção')).toBeTruthy();
      expect(within(today).getByText('Glúten: sim').className).toBe('is-contains');
      // os outros dias da semana não têm almoço divulgado
      expect(screen.getAllByText('Não divulgado')).toHaveLength(6);
      // itens fixos no topo, não repetidos em cada cartão
      expect(screen.getAllByText(/Arroz branco · Feijão/)).toHaveLength(1);
    });

    it('tocar num dia abre o cardápio completo daquele dia', async () => {
      mockMenu([entry({ main_dish: 'Frango assado c/ ervas' })]);
      const days = await openWeek();

      fireEvent.click(within(days[0]).getByRole('button'));

      expect(screen.queryByText('Não divulgado')).toBeNull();
      expect(screen.getByRole('heading', { level: 2 }).textContent).toMatch(/^Segunda/);
    });

    it('trocar a refeição mostra o prato daquela refeição', async () => {
      mockMenu([
        entry({ main_dish: 'Frango assado c/ ervas' }),
        entry({ id: 'e2', meal: 'jantar', main_dish: 'Sopa de legumes' }),
      ]);
      await openWeek();
      expect(screen.queryByText('Sopa de legumes')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /Jantar/ }));

      expect(screen.getByText('Sopa de legumes')).toBeTruthy();
      expect(screen.queryByText('Frango assado c/ ervas')).toBeNull();
    });
  });
});

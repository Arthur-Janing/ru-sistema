// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminMenuManager } from './AdminMenuManager';

// RF01/RF02 — cadastro/atualização de cardápio, incluindo a informação
// nutricional opcional (calorias, macros e alérgenos).

const get = vi.fn();
const post = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    delete: vi.fn(),
  },
}));

// corpo da última refeição enviada: POST /menu (uma) ou o 1º item de
// POST /menu/bulk (almoço + jantar igual, o padrão do painel)
function lastPostBody(): Record<string, unknown> {
  const body = post.mock.calls[post.mock.calls.length - 1][1] as Record<string, unknown>;
  return Array.isArray(body.entries) ? (body.entries[0] as Record<string, unknown>) : body;
}

describe('AdminMenuManager', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    get.mockResolvedValue([]);
    post.mockResolvedValue({});
  });
  afterEach(cleanup);

  it('exige o prato principal', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText('Informe o prato principal.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('salva sem informação nutricional quando a seção fica vazia', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Arroz e feijão');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText('Cardápio salvo para almoço e jantar.')).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
    // almoço grava o jantar igual (padrão do RU), num só lote
    expect(post.mock.calls[0][0]).toBe('/menu/bulk');
    const { entries } = post.mock.calls[0][1] as { entries: Record<string, unknown>[] };
    expect(entries.map((e) => e.meal)).toEqual(['almoco', 'jantar']);
    expect(entries[1]).toMatchObject({ mainDish: 'Arroz e feijão' });
    expect(lastPostBody()).toMatchObject({ meal: 'almoco', mainDish: 'Arroz e feijão' });
    expect(lastPostBody().nutritionInfo).toBeUndefined();
  });

  it('desmarcando "jantar com o mesmo cardápio" salva só o almoço', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.click(screen.getByLabelText('Jantar com o mesmo cardápio do almoço'));
    await user.type(screen.getByLabelText('Prato principal'), 'Arroz e feijão');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText(/Cardápio salvo/)).toBeTruthy();
    expect(post.mock.calls[0][0]).toBe('/menu');
    expect(lastPostBody()).toMatchObject({ meal: 'almoco' });
  });

  it('cadastra o café da manhã', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.click(screen.getByRole('button', { name: 'Café da manhã' }));
    await user.type(screen.getByLabelText('Prato principal'), 'Pão com ovos');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText(/Cardápio salvo/)).toBeTruthy();
    expect(lastPostBody()).toMatchObject({ meal: 'cafe', mainDish: 'Pão com ovos' });
  });

  it('envia calorias, macros e alérgenos convertidos para o formato do backend', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Frango grelhado');
    await user.type(screen.getByLabelText('Calorias (kcal)'), '650');
    await user.type(screen.getByLabelText('Proteínas (g)'), '30.5');
    await user.type(screen.getByLabelText('Alérgenos'), 'glúten, leite; ovos');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText(/Cardápio salvo/)).toBeTruthy();
    expect(lastPostBody().nutritionInfo).toEqual({
      calorias: 650,
      proteinas: 30.5,
      alergenos: ['glúten', 'leite', 'ovos'],
    });
  });

  it('limpa o formulário depois de salvar', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Frango grelhado');
    await user.type(screen.getByLabelText('Calorias (kcal)'), '650');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));
    await screen.findByText(/Cardápio salvo/);

    expect((screen.getByLabelText('Prato principal') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Calorias (kcal)') as HTMLInputElement).value).toBe('');
  });

  it('valor nutricional negativo é recusado no JavaScript, apontando o campo, sem chamar a API', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Frango grelhado');
    await user.type(screen.getByLabelText('Calorias (kcal)'), '-5');
    // fireEvent.submit ignora o min="0" nativo e exercita a validação em JS.
    fireEvent.submit(screen.getByRole('button', { name: 'Salvar cardápio' }).closest('form')!);

    expect(
      await screen.findByText('Calorias: informe um número maior ou igual a zero.')
    ).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });
});

// RF01 — quadro do RU: guarnição, saladas e sim/não de lácteos, glúten e
// origem animal por item.
describe('AdminMenuManager — guarnição, saladas e marcações', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    get.mockResolvedValue([]);
    post.mockResolvedValue({});
  });
  afterEach(cleanup);

  it('envia guarnição, saladas e as marcações de cada item', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Strogonoff');
    await user.click(screen.getByLabelText('Contém lácteos'));
    await user.type(screen.getByLabelText('Guarnição'), 'Macarrão ao pesto');
    // com guarnição preenchida aparecem as caixas dela (a 2ª "Contém glúten")
    await user.click(screen.getAllByLabelText('Contém glúten')[1]);
    await user.click(screen.getByLabelText('Adição de origem animal'));
    await user.type(screen.getByLabelText('Saladas'), '2 opções');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText(/Cardápio salvo/)).toBeTruthy();
    expect(lastPostBody()).toMatchObject({
      mainDish: 'Strogonoff',
      garnish: 'Macarrão ao pesto',
      salads: '2 opções',
      itemFlags: {
        main_dish: { lactose: true, gluten: false },
        garnish: { lactose: false, gluten: true, animal_origin: true },
      },
    });
  });

  it('sem guarnição, declara só o prato principal', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Frango grelhado');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    await screen.findByText(/Cardápio salvo/);
    expect(lastPostBody().itemFlags).toEqual({ main_dish: { lactose: false, gluten: false } });
    expect(lastPostBody().garnish).toBeUndefined();
  });
});

// RF01/RF02 — itens fixos ajustados só numa refeição (sql/016): o campo
// começa com a lista padrão de "Configurações" e vai em fixedItems; sem
// ajustar, fixedItems não é enviado (a refeição usa a lista padrão).
describe('AdminMenuManager — itens fixos desta refeição', () => {
  const settings = {
    fixedItems: ['Arroz branco', 'Arroz integral', 'Feijão'],
    nutritionist: '',
    notice: '',
  };

  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    get.mockImplementation(async (path: string) =>
      path.startsWith('/menu/settings') ? settings : []
    );
    post.mockResolvedValue({});
  });
  afterEach(cleanup);

  it('sem ajustar, não envia fixedItems', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Frango grelhado');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    await screen.findByText(/Cardápio salvo/);
    expect(lastPostBody().fixedItems).toBeUndefined();
  });

  it('os itens fixos já vêm preenchidos com a lista padrão; a seta abre para mudar', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    // fechado: só o resumo, já preenchido
    const toggle = await screen.findByRole('button', { name: /^Mudar itens fixos — / });
    await screen.findByText('Arroz branco · Arroz integral · Feijão');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('group', { name: /^Itens fixos — / })).toBeNull();

    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const group = await screen.findByRole('group', { name: /^Itens fixos — / });
    await within(group).findByRole('button', { name: 'Arroz integral', pressed: true });
    expect(
      within(group)
        .getAllByRole('button', { pressed: true })
        .map((b) => b.textContent)
    ).toEqual(['Arroz branco', 'Arroz integral', 'Feijão']);
    expect(screen.queryByRole('button', { name: /Voltar aos itens fixos padrão/ })).toBeNull();
  });

  it('desmarcar e acrescentar um item envia a lista desta refeição', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Feijoada');
    await user.click(screen.getByRole('button', { name: /^Mudar itens fixos — / }));
    const group = await screen.findByRole('group', { name: /^Itens fixos — / });
    await user.click(await within(group).findByRole('button', { name: 'Arroz integral' }));
    await user.click(within(group).getByRole('button', { name: 'Feijão' }));
    // Enter no "outro item" acrescenta, não envia o formulário
    await user.type(screen.getByLabelText(/^Outro item fixo — /), 'Feijão preto{enter}');
    expect(post).not.toHaveBeenCalled();
    expect(within(group).getByRole('button', { name: 'Feijão preto', pressed: true })).toBeTruthy();
    // o resumo acompanha e avisa que é só desta refeição
    expect(screen.getByText('Arroz branco · Feijão preto')).toBeTruthy();
    expect(screen.getByText('Só nesta refeição')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    await screen.findByText(/Cardápio salvo/);
    // almoço + jantar igual: os dois levam a lista ajustada
    const { entries } = post.mock.calls[0][1] as { entries: Record<string, unknown>[] };
    expect(entries[0].fixedItems).toEqual(['Arroz branco', 'Feijão preto']);
    expect(entries[1].fixedItems).toEqual(['Arroz branco', 'Feijão preto']);
  });

  it('"Voltar ao padrão" (ou remarcar o que tirou) volta a não enviar fixedItems', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Feijoada');
    await user.click(screen.getByRole('button', { name: /^Mudar itens fixos — / }));
    const group = await screen.findByRole('group', { name: /^Itens fixos — / });
    const integral = await within(group).findByRole('button', { name: 'Arroz integral' });
    await user.click(integral);
    await user.click(screen.getByRole('button', { name: /Voltar aos itens fixos padrão/ }));
    expect(integral.getAttribute('aria-pressed')).toBe('true');

    // tirar e pôr de volta o mesmo item também é a lista padrão
    await user.click(integral);
    await user.click(integral);
    expect(screen.queryByRole('button', { name: /Voltar aos itens fixos padrão/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));
    await screen.findByText(/Cardápio salvo/);
    expect(lastPostBody().fixedItems).toBeUndefined();
  });

  it('escolher o prato na lista do catálogo marca lácteos, glúten e origem animal', async () => {
    const user = userEvent.setup();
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
    get.mockImplementation(async (path: string) =>
      path === '/dishes'
        ? [
            dish('Lasanha à bolonhesa', 'carne', { lactose: true, gluten: true }),
            dish('Farofa c/ banana', 'guarnicao', { animal_origin: true }),
          ]
        : []
    );
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'bolonh');
    await user.click(await screen.findByRole('option', { name: /Lasanha à bolonhesa/ }));
    await user.type(screen.getByLabelText('Guarnição'), 'farofa');
    await user.click(await screen.findByRole('option', { name: /Farofa c\/ banana/ }));
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    await screen.findByText(/Cardápio salvo/);
    expect(lastPostBody()).toMatchObject({
      mainDish: 'Lasanha à bolonhesa',
      garnish: 'Farofa c/ banana',
      itemFlags: {
        main_dish: { lactose: true, gluten: true },
        garnish: { lactose: false, gluten: false, animal_origin: true },
      },
    });
  });
});

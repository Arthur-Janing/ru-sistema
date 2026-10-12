// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import { todayISO } from '../../lib/dates';
import type { MenuEntry } from '../../types';
import { CardapioPage } from '.';

// RF03/RF04 — consulta pública do cardápio, agora com a informação
// nutricional opcional.

const get = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args) },
}));

function entry(overrides: Partial<MenuEntry>): MenuEntry {
  return {
    id: 'e1',
    date: todayISO(),
    meal: 'almoco',
    main_dish: 'Arroz e feijão',
    sides: null,
    dessert: null,
    nutrition_info: null,
    created_by_id: null,
    updated_at: '2026-09-10T12:00:00Z',
    ...overrides,
  };
}

describe('CardapioPage', () => {
  beforeEach(() => {
    get.mockReset();
    localStorage.clear();
  });
  afterEach(cleanup);

  // RF03 — sem rede, mostra a última semana guardada no aparelho
  it('sem resposta da API mostra o cardápio visto por último, avisando de quando é', async () => {
    get.mockResolvedValueOnce([entry({ main_dish: 'Feijoada' })]);
    const first = render(<CardapioPage />);
    await screen.findByText('Feijoada');
    first.unmount();

    get.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<CardapioPage />);

    expect(await screen.findByText('Feijoada')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(
      /Sem conexão com o servidor\. Mostrando o cardápio visto por último em \d{2}\/\d{2} às \d{2}:\d{2}\./
    );
    expect(screen.queryByText(/Não foi possível/)).toBeNull();
  });

  it('mostra prato, acompanhamento e sobremesa do dia', async () => {
    get.mockResolvedValue([entry({ sides: 'Salada', dessert: 'Banana' })]);
    render(<CardapioPage />);

    expect(await screen.findByText('Arroz e feijão')).toBeTruthy();
    expect(screen.getByText('Salada')).toBeTruthy();
    expect(screen.getByText('Sobremesa: Banana')).toBeTruthy();
  });

  it('mostra o resumo nutricional e os alérgenos quando informados', async () => {
    get.mockResolvedValue([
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
    get.mockResolvedValue([entry({ nutrition_info: null })]);
    render(<CardapioPage />);

    await screen.findByText('Arroz e feijão');
    expect(screen.queryByText(/kcal/)).toBeNull();
    expect(screen.queryByText(/Alérgenos/)).toBeNull();
  });

  it('sem entrada para a refeição mostra "Cardápio não divulgado"', async () => {
    get.mockResolvedValue([entry({ meal: 'almoco' })]);
    render(<CardapioPage />);

    await screen.findByText('Arroz e feijão');
    expect(screen.getAllByText(/Cardápio não divulgado/)).toHaveLength(2); // café e jantar
  });

  it('mostra o café da manhã como terceira refeição do dia', async () => {
    get.mockResolvedValue([entry({ meal: 'cafe', main_dish: 'Pão com manteiga e café' })]);
    render(<CardapioPage />);

    expect(await screen.findByText('Pão com manteiga e café')).toBeTruthy();
    expect(screen.getByText('Café da manhã')).toBeTruthy();
    expect(screen.getAllByText(/Cardápio não divulgado/)).toHaveLength(2); // almoço e jantar
  });

  it('erro da API aparece na tela', async () => {
    get.mockRejectedValue(new ApiError('Não foi possível consultar o cardápio', 500));
    render(<CardapioPage />);

    expect(await screen.findByText('Não foi possível consultar o cardápio')).toBeTruthy();
  });
});

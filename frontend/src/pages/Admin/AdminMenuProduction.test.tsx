// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductionReport } from '../../types';
import { AdminMenuProduction } from './AdminMenuProduction';
import { ProductionPanel } from './ProductionPanel';

// RF09–RF11 — refeições servidas e resto-ingesta: registro na aba Cardápio
// e o painel do dashboard.

const get = vi.fn();
const put = vi.fn();
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    put: (...args: unknown[]) => put(...args),
  },
}));

describe('AdminMenuProduction', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 28, 10, 0)); // quarta, 28/10
    get.mockReset();
    put.mockReset();
    get.mockResolvedValue([
      {
        date: '2026-10-26',
        meal: 'almoco',
        servedCount: 500,
        distributedKg: 250,
        leftoverKg: 20,
        surplusKg: null,
      },
    ]);
    put.mockResolvedValue([]);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const input = (field: string, row: RegExp) =>
    screen.getByLabelText(new RegExp(`^${field} — ${row.source}`)) as HTMLInputElement;

  it('carrega a semana e mostra o índice de resto-ingesta de cada refeição', async () => {
    render(<AdminMenuProduction />);
    expect(await screen.findByText('8%')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/production?from=2026-10-26&to=2026-11-01');
    expect(input('Refeições servidas', /Almoço de segunda/).value).toBe('500');
    expect(screen.getByText(/40 g\/pessoa/)).toBeTruthy();
  });

  it('salva só as refeições que mudaram, aceitando vírgula decimal', async () => {
    const user = userEvent.setup();
    render(<AdminMenuProduction />);
    await screen.findByText('8%');

    await user.type(input('Refeições servidas', /Jantar de terça/), '320');
    await user.type(input('Distribuído', /Jantar de terça/), '140,5');
    await user.type(input('Resto', /Jantar de terça/), '9,8');
    await user.click(screen.getByRole('button', { name: /Salvar semana/ }));

    expect(put).toHaveBeenCalledWith('/production', {
      entries: [
        {
          date: '2026-10-27',
          meal: 'jantar',
          servedCount: 320,
          distributedKg: 140.5,
          leftoverKg: 9.8,
          surplusKg: null,
        },
      ],
    });
    expect(await screen.findByText('1 refeição salva.')).toBeTruthy();
  });

  it('não deixa o resto passar do distribuído', async () => {
    const user = userEvent.setup();
    render(<AdminMenuProduction />);
    await screen.findByText('8%');

    await user.type(input('Distribuído', /Café da manhã de quarta/), '10');
    await user.type(input('Resto', /Café da manhã de quarta/), '12');
    await user.click(screen.getByRole('button', { name: /Salvar semana/ }));

    expect(await screen.findByText(/o resto não pode passar do peso distribuído/)).toBeTruthy();
    expect(put).not.toHaveBeenCalled();
  });
});

const report: ProductionReport = {
  slots: 3,
  served: 1200,
  participation: { evaluations: 60, served: 1200, rate: 5 },
  rest: { distributedKg: 600, leftoverKg: 84, index: 14, perCapitaG: 70 },
  surplus: null,
  byMeal: [{ meal: 'almoco', served: 1200, participationRate: 5, restIndex: 14 }],
  dishes: [
    {
      mainDish: 'Peixe ao molho',
      slots: 2,
      restIndex: 18,
      leftoverPerCapitaG: 90,
      average: 2,
      answered: 30,
      negatives: 18,
    },
    {
      mainDish: 'Frango assado',
      slots: 1,
      restIndex: 6,
      leftoverPerCapitaG: 30,
      average: 4.6,
      answered: 40,
      negatives: 2,
    },
  ],
  restLimit: 10,
};

describe('ProductionPanel', () => {
  afterEach(cleanup);
  const scale = { min: 1, max: 5 };

  it('sem registro, explica onde registrar', () => {
    render(<ProductionPanel production={null} dishScale={scale} target={75} />);
    expect(screen.getByText(/Cardápio → Produção e/)).toBeTruthy();
  });

  it('mostra participação, resto-ingesta e marca o prato com nota baixa e muito resto', () => {
    render(<ProductionPanel production={report} dishScale={scale} target={75} />);
    expect(screen.getByText('5%')).toBeTruthy();
    expect(screen.getByText('14%')).toBeTruthy();
    expect(screen.getByText(/referência: até 10%/)).toBeTruthy();

    const badges = screen.getAllByText('nota baixa e muito resto');
    expect(badges).toHaveLength(1);
    expect(badges[0].closest('tr')?.textContent).toContain('Peixe ao molho');
  });
});

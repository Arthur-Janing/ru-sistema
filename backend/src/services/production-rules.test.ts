import { describe, expect, it } from 'vitest';
import { DishReport, SlotFacts } from '../types/evaluation';
import { MealProduction } from '../types/production';
import { buildProductionReport } from './production-rules';

function slot(date: string, meal: SlotFacts['meal'], evaluations: number): SlotFacts {
  const acc = { answered: 0, sum: 0, negatives: 0 };
  return {
    date,
    meal,
    evaluations,
    indexSum: 0,
    indexN: 0,
    focus: acc,
    dish: acc,
    topReason: null,
  };
}

function prod(overrides: Partial<MealProduction> & Pick<MealProduction, 'date' | 'meal'>) {
  return {
    servedCount: null,
    distributedKg: null,
    leftoverKg: null,
    surplusKg: null,
    ...overrides,
  } as MealProduction;
}

const dish = (mainDish: string, average: number, answered: number): DishReport => ({
  mainDish,
  servings: 1,
  evaluations: answered,
  answered,
  average,
  negatives: 0,
  index: null,
});

const FILTERS = { from: '2026-10-26', to: '2026-11-01' };

describe('buildProductionReport', () => {
  it('sem registro de produção no período, null (o dashboard explica como começar)', () => {
    expect(buildProductionReport([], [], [], FILTERS, [])).toBeNull();
  });

  it('participação = avaliações ÷ servidas, só nas refeições com o número servido', () => {
    const report = buildProductionReport(
      [
        prod({ date: '2026-10-27', meal: 'almoco', servedCount: 500 }),
        prod({ date: '2026-10-27', meal: 'jantar', servedCount: 300 }),
        // sem servidas: não entra na conta (as 40 avaliações dela não contam)
        prod({ date: '2026-10-28', meal: 'almoco', leftoverKg: 10, distributedKg: 200 }),
      ],
      [
        slot('2026-10-27', 'almoco', 25),
        slot('2026-10-27', 'jantar', 15),
        slot('2026-10-28', 'almoco', 40),
      ],
      [],
      FILTERS,
      []
    )!;

    expect(report.slots).toBe(3);
    expect(report.served).toBe(800);
    expect(report.participation).toEqual({ evaluations: 40, served: 800, rate: 5 });
    expect(report.byMeal.map((m) => [m.meal, m.participationRate])).toEqual([
      ['almoco', 5],
      ['jantar', 5],
    ]);
  });

  it('resto-ingesta = resto ÷ distribuído (%), e resto por pessoa em gramas', () => {
    const report = buildProductionReport(
      [
        prod({
          date: '2026-10-27',
          meal: 'almoco',
          servedCount: 500,
          distributedKg: 250,
          leftoverKg: 20,
        }),
        prod({
          date: '2026-10-28',
          meal: 'almoco',
          servedCount: 500,
          distributedKg: 250,
          leftoverKg: 30,
        }),
        prod({ date: '2026-10-29', meal: 'almoco', surplusKg: 12.5, servedCount: 250 }),
      ],
      [],
      [],
      FILTERS,
      []
    )!;

    expect(report.rest).toEqual({
      distributedKg: 500,
      leftoverKg: 50,
      index: 10,
      perCapitaG: 50, // 50 kg ÷ 1000 refeições
    });
    expect(report.surplus).toEqual({ kg: 12.5, perCapitaG: 50 });
    expect(report.restLimit).toBe(10);
  });

  it('cruza o resto de cada prato com a nota, do maior resto para o menor', () => {
    const report = buildProductionReport(
      [
        prod({
          date: '2026-10-27',
          meal: 'almoco',
          servedCount: 400,
          distributedKg: 200,
          leftoverKg: 30,
        }),
        prod({
          date: '2026-10-28',
          meal: 'almoco',
          servedCount: 400,
          distributedKg: 200,
          leftoverKg: 10,
        }),
        prod({
          date: '2026-10-29',
          meal: 'almoco',
          servedCount: 400,
          distributedKg: 200,
          leftoverKg: 34,
        }),
      ],
      [],
      [
        { date: '2026-10-27', meal: 'almoco', main_dish: 'Peixe ao molho' },
        { date: '2026-10-28', meal: 'almoco', main_dish: 'Frango assado' },
        // o mesmo prato escrito diferente é o mesmo prato
        { date: '2026-10-29', meal: 'almoco', main_dish: '  peixe ao  molho' },
      ],
      FILTERS,
      [dish('Peixe ao molho', 2.1, 30), dish('Frango assado', 4.5, 40)]
    )!;

    expect(report.dishes).toEqual([
      {
        mainDish: 'Peixe ao molho',
        slots: 2,
        restIndex: 16,
        leftoverPerCapitaG: 80,
        average: 2.1,
        answered: 30,
        negatives: 0,
      },
      {
        mainDish: 'Frango assado',
        slots: 1,
        restIndex: 5,
        leftoverPerCapitaG: 25,
        average: 4.5,
        answered: 40,
        negatives: 0,
      },
    ]);
  });

  it('respeita o filtro de refeição do dashboard', () => {
    const report = buildProductionReport(
      [
        prod({ date: '2026-10-27', meal: 'almoco', servedCount: 500 }),
        prod({ date: '2026-10-27', meal: 'jantar', servedCount: 300 }),
      ],
      [],
      [],
      { ...FILTERS, meal: 'jantar' },
      []
    )!;
    expect(report.served).toBe(300);
    expect(report.byMeal.map((m) => m.meal)).toEqual(['jantar']);
  });
});

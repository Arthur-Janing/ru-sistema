import { DishReport, EvaluationFilters, MenuDish, SlotFacts } from '../types/evaluation';
import { Meal } from '../types/menu';
import { MealProduction, ProductionReport, REST_INDEX_LIMIT } from '../types/production';
import { dishKey } from './evaluation-rules';

// RF09–RF11 — regras puras do relatório de produção e resto-ingesta (sem
// I/O), testáveis direto. Cruza meal_production com as refeições avaliadas
// (slots da RPC do relatório) e com os pratos do cardápio.

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

interface Totals {
  served: number;
  participationServed: number;
  participationEvaluations: number;
  distributedKg: number;
  leftoverKg: number;
  restPairs: number;
  perCapitaLeftover: number;
  perCapitaServed: number;
  surplusKg: number;
  surplusRows: number;
  surplusServed: number;
}

function emptyTotals(): Totals {
  return {
    served: 0,
    participationServed: 0,
    participationEvaluations: 0,
    distributedKg: 0,
    leftoverKg: 0,
    restPairs: 0,
    perCapitaLeftover: 0,
    perCapitaServed: 0,
    surplusKg: 0,
    surplusRows: 0,
    surplusServed: 0,
  };
}

function add(t: Totals, row: MealProduction, evaluations: number) {
  const served = row.servedCount ?? 0;
  if (row.servedCount !== null) t.served += served;
  if (served > 0) {
    t.participationServed += served;
    t.participationEvaluations += evaluations;
  }
  if (row.distributedKg !== null && row.leftoverKg !== null) {
    t.distributedKg += row.distributedKg;
    t.leftoverKg += row.leftoverKg;
    t.restPairs += 1;
  }
  if (row.leftoverKg !== null && served > 0) {
    t.perCapitaLeftover += row.leftoverKg;
    t.perCapitaServed += served;
  }
  if (row.surplusKg !== null) {
    t.surplusKg += row.surplusKg;
    t.surplusRows += 1;
    if (served > 0) t.surplusServed += served;
  }
}

const restIndexOf = (t: Totals) =>
  t.restPairs > 0 && t.distributedKg > 0 ? round1((t.leftoverKg / t.distributedKg) * 100) : null;
const perCapitaOf = (kg: number, served: number) =>
  served > 0 ? Math.round((kg * 1000) / served) : null;
const participationOf = (t: Totals) =>
  t.participationServed > 0
    ? round1((t.participationEvaluations / t.participationServed) * 100)
    : null;

/**
 * Taxa de participação (avaliações ÷ refeições servidas), índice de
 * resto-ingesta (resto ÷ distribuído) e resto/sobra por pessoa do período,
 * por refeição e por prato. null quando não há nenhum registro de produção
 * no período — o dashboard explica como começar.
 */
export function buildProductionReport(
  production: MealProduction[],
  slots: SlotFacts[],
  menu: MenuDish[],
  filters: EvaluationFilters,
  dishReports: DishReport[]
): ProductionReport | null {
  const rows = production.filter((r) => !filters.meal || r.meal === filters.meal);
  if (rows.length === 0) return null;

  const evaluationsBySlot = new Map(slots.map((s) => [`${s.date}|${s.meal}`, s.evaluations]));
  const dishBySlot = new Map<string, { key: string; name: string }>();
  for (const entry of menu) {
    const key = dishKey(entry.main_dish);
    if (key) dishBySlot.set(`${entry.date}|${entry.meal}`, { key, name: entry.main_dish.trim() });
  }

  const total = emptyTotals();
  const byMeal = new Map<Meal, Totals>();
  const byDish = new Map<string, { name: string; slots: number; totals: Totals }>();

  for (const row of rows) {
    const slotKey = `${row.date}|${row.meal}`;
    const evaluations = evaluationsBySlot.get(slotKey) ?? 0;
    add(total, row, evaluations);

    const meal = byMeal.get(row.meal) ?? emptyTotals();
    add(meal, row, evaluations);
    byMeal.set(row.meal, meal);

    const dish = dishBySlot.get(slotKey);
    if (dish && row.distributedKg !== null && row.leftoverKg !== null) {
      const acc = byDish.get(dish.key) ?? { name: dish.name, slots: 0, totals: emptyTotals() };
      acc.slots += 1;
      add(acc.totals, row, evaluations);
      byDish.set(dish.key, acc);
    }
  }

  const ratings = new Map(dishReports.map((d) => [dishKey(d.mainDish), d]));
  const mealOrder: Meal[] = ['cafe', 'almoco', 'jantar'];

  return {
    slots: rows.length,
    served: total.served,
    participation:
      total.participationServed > 0
        ? {
            evaluations: total.participationEvaluations,
            served: total.participationServed,
            rate: participationOf(total),
          }
        : null,
    rest:
      total.restPairs > 0
        ? {
            distributedKg: round1(total.distributedKg),
            leftoverKg: round1(total.leftoverKg),
            index: restIndexOf(total),
            perCapitaG: perCapitaOf(total.perCapitaLeftover, total.perCapitaServed),
          }
        : null,
    surplus:
      total.surplusRows > 0
        ? {
            kg: round1(total.surplusKg),
            perCapitaG: perCapitaOf(total.surplusKg, total.surplusServed),
          }
        : null,
    byMeal: [...byMeal.entries()]
      .sort(([a], [b]) => mealOrder.indexOf(a) - mealOrder.indexOf(b))
      .map(([meal, t]) => ({
        meal,
        served: t.served,
        participationRate: participationOf(t),
        restIndex: restIndexOf(t),
      })),
    dishes: [...byDish.entries()]
      .map(([key, d]) => {
        const rating = ratings.get(key);
        return {
          mainDish: d.name,
          slots: d.slots,
          restIndex: restIndexOf(d.totals),
          leftoverPerCapitaG: perCapitaOf(d.totals.perCapitaLeftover, d.totals.perCapitaServed),
          average: rating?.average ?? null,
          answered: rating?.answered ?? 0,
          negatives: rating?.negatives ?? 0,
        };
      })
      .sort(
        (a, b) =>
          (b.restIndex ?? -1) - (a.restIndex ?? -1) || a.mainDish.localeCompare(b.mainDish, 'pt-BR')
      ),
    restLimit: REST_INDEX_LIMIT,
  };
}

import { supabase } from '../lib/supabase';
import { Meal } from '../types/menu';
import { MealProduction } from '../types/production';
import { ServiceError } from '../utils/service-error';

// RF09–RF11 — refeições servidas e resto-ingesta (meal_production, sql/026).

interface ProductionRow {
  date: string;
  meal: Meal;
  served_count: number | null;
  distributed_kg: number | string | null;
  leftover_kg: number | string | null;
  surplus_kg: number | string | null;
}

// numeric do Postgres pode chegar como texto pelo PostgREST
const num = (v: number | string | null) => (v === null ? null : Number(v));

function toProduction(row: ProductionRow): MealProduction {
  return {
    date: row.date,
    meal: row.meal,
    servedCount: row.served_count,
    distributedKg: num(row.distributed_kg),
    leftoverKg: num(row.leftover_kg),
    surplusKg: num(row.surplus_kg),
  };
}

export async function listProduction(from: string, to: string): Promise<MealProduction[]> {
  const { data, error } = await supabase
    .from('meal_production')
    .select('date, meal, served_count, distributed_kg, leftover_kg, surplus_kg')
    .gte('date', from)
    .lte('date', to)
    .order('date', { ascending: true })
    // até 366 dias × 3 refeições cabe numa página do PostgREST
    .limit(1100);

  if (error) {
    console.error('Erro ao consultar a produção:', error);
    throw new ServiceError(500, 'Não foi possível carregar a produção');
  }
  return ((data ?? []) as ProductionRow[]).map(toProduction);
}

const isEmpty = (p: MealProduction) =>
  p.servedCount === null &&
  p.distributedKg === null &&
  p.leftoverKg === null &&
  p.surplusKg === null;

// Grava a semana de uma vez: refeição com algum número vira upsert; sem
// nenhum número, o registro sai (apagar todos os campos = "não registrado").
export async function saveProduction(
  entries: MealProduction[],
  actorId: string
): Promise<MealProduction[]> {
  const filled = entries.filter((e) => !isEmpty(e));
  const cleared = entries.filter(isEmpty);

  if (filled.length > 0) {
    const { error } = await supabase.from('meal_production').upsert(
      filled.map((e) => ({
        date: e.date,
        meal: e.meal,
        served_count: e.servedCount,
        distributed_kg: e.distributedKg,
        leftover_kg: e.leftoverKg,
        surplus_kg: e.surplusKg,
        updated_by_id: actorId,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: 'date,meal' }
    );
    if (error) {
      console.error('Erro ao gravar a produção:', error);
      throw new ServiceError(500, 'Não foi possível salvar a produção');
    }
  }

  for (const e of cleared) {
    const { error } = await supabase
      .from('meal_production')
      .delete()
      .eq('date', e.date)
      .eq('meal', e.meal);
    if (error) {
      console.error('Erro ao limpar a produção:', error);
      throw new ServiceError(500, 'Não foi possível salvar a produção');
    }
  }

  return filled;
}

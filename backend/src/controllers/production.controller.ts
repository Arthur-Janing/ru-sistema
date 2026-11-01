import { Request, Response } from 'express';
import * as productionService from '../services/production.service';
import { MealProduction } from '../types/production';
import { addDays } from '../utils/dates';
import { handleServiceError } from '../utils/service-error';
import { isValidDate, isValidMeal } from '../utils/validation';

// Mesmos limites do check no SQL (sql/026).
const MAX_SERVED = 20000;
const MAX_KG = 10000;
// a semana inteira do painel (7 dias × 3 refeições), com folga para duas
const MAX_ENTRIES = 42;
const MAX_PERIOD_DAYS = 366;

function optionalNumber(
  value: unknown,
  { integer, min, max }: { integer: boolean; min: number; max: number }
): number | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (integer && !Number.isInteger(value)) return undefined;
  if (value < min || value > max) return undefined;
  return integer ? value : Math.round(value * 100) / 100;
}

function parseEntry(raw: unknown, index: number): MealProduction | string {
  const { date, meal, servedCount, distributedKg, leftoverKg, surplusKg } = (raw ?? {}) as Record<
    string,
    unknown
  >;
  const at = `entries[${index}]`;
  if (!isValidDate(date)) return `${at}: date é obrigatório no formato YYYY-MM-DD`;
  if (!isValidMeal(meal)) return `${at}: meal deve ser 'cafe', 'almoco' ou 'jantar'`;

  const served = optionalNumber(servedCount, { integer: true, min: 0, max: MAX_SERVED });
  if (served === undefined)
    return `${at}: refeições servidas deve ser um inteiro de 0 a ${MAX_SERVED}`;
  const distributed = optionalNumber(distributedKg, { integer: false, min: 0.01, max: MAX_KG });
  if (distributed === undefined) return `${at}: peso distribuído deve ser de 0,01 a ${MAX_KG} kg`;
  const leftover = optionalNumber(leftoverKg, { integer: false, min: 0, max: MAX_KG });
  if (leftover === undefined) return `${at}: resto deve ser de 0 a ${MAX_KG} kg`;
  const surplus = optionalNumber(surplusKg, { integer: false, min: 0, max: MAX_KG });
  if (surplus === undefined) return `${at}: sobra limpa deve ser de 0 a ${MAX_KG} kg`;
  if (leftover !== null && distributed !== null && leftover > distributed) {
    return `${at}: o resto não pode passar do peso distribuído`;
  }

  return {
    date,
    meal,
    servedCount: served,
    distributedKg: distributed,
    leftoverKg: leftover,
    surplusKg: surplus,
  };
}

// RF09–RF11 — produção de um período (aba Cardápio → Produção e dashboard).
export async function list(req: Request, res: Response) {
  const { from, to } = req.query;
  if (!isValidDate(from) || !isValidDate(to)) {
    return res.status(400).json({ error: 'from e to são obrigatórios, no formato YYYY-MM-DD' });
  }
  if (from > to || addDays(from, MAX_PERIOD_DAYS) < to) {
    return res.status(400).json({ error: `Período inválido (até ${MAX_PERIOD_DAYS} dias)` });
  }

  try {
    return res.json(await productionService.listProduction(from, to));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF09–RF11 — grava a produção de várias refeições de uma vez (a semana).
// Refeição com todos os campos vazios = apagar o registro.
export async function save(req: Request, res: Response) {
  const { entries } = (req.body ?? {}) as { entries?: unknown };
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_ENTRIES) {
    return res
      .status(400)
      .json({ error: `entries deve ser uma lista de 1 a ${MAX_ENTRIES} refeições` });
  }

  const parsed: MealProduction[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of entries.entries()) {
    const entry = parseEntry(raw, index);
    if (typeof entry === 'string') return res.status(400).json({ error: entry });
    const key = `${entry.date}|${entry.meal}`;
    if (seen.has(key)) {
      return res.status(400).json({ error: `entries[${index}]: refeição repetida no lote` });
    }
    seen.add(key);
    parsed.push(entry);
  }

  try {
    return res.json(await productionService.saveProduction(parsed, req.user!.id));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

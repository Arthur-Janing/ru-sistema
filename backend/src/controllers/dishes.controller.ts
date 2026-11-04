import { Request, Response } from 'express';
import * as dishesService from '../services/dishes.service';
import { DISH_CATEGORIES, DishCategory, DishInput } from '../types/dish';
import { handleServiceError } from '../utils/service-error';

// RF01/RF02 — catálogo de pratos (sql/029), na aba Cardápio do painel.

const NAME_LENGTH = { min: 2, max: 200 };
// itens fixos têm o limite da lista de itens fixos (menu.controller.ts)
const FIXED_NAME_MAX = 60;

function isCategory(value: unknown): value is DishCategory {
  return (DISH_CATEGORIES as readonly unknown[]).includes(value);
}

function parseName(value: unknown, category: DishCategory | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const name = value.trim().replace(/\s+/g, ' ');
  const max = category === 'fixo' ? FIXED_NAME_MAX : NAME_LENGTH.max;
  return name.length >= NAME_LENGTH.min && name.length <= max ? name : undefined;
}

const CATEGORY_ERROR = `category deve ser ${DISH_CATEGORIES.map((c) => `'${c}'`).join(', ')}`;
const nameError = (category: DishCategory | undefined) =>
  `name deve ter de ${NAME_LENGTH.min} a ${category === 'fixo' ? FIXED_NAME_MAX : NAME_LENGTH.max} caracteres`;

// Campos opcionais comuns a POST e PATCH; devolve a mensagem de erro ou o
// pedaço validado.
function parseFlags(body: Record<string, unknown>): DishInput | string {
  const input: DishInput = {};
  for (const [field, key] of [
    ['lactose', 'lactose'],
    ['gluten', 'gluten'],
    ['animalOrigin', 'animalOrigin'],
    ['active', 'active'],
  ] as const) {
    const value = body[field];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') return `${field} deve ser booleano`;
    input[key] = value;
  }
  return input;
}

export async function list(_req: Request, res: Response) {
  try {
    return res.json(await dishesService.listDishes());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function create(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (!isCategory(body.category)) return res.status(400).json({ error: CATEGORY_ERROR });
  const name = parseName(body.name, body.category);
  if (!name) return res.status(400).json({ error: nameError(body.category) });
  const flags = parseFlags(body);
  if (typeof flags === 'string') return res.status(400).json({ error: flags });

  try {
    const { dish, reactivated } = await dishesService.createDish({
      ...flags,
      category: body.category,
      name,
    });
    // desativado que voltou para a lista: não é registro novo
    return res.status(reactivated ? 200 : 201).json(dish);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function update(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const flags = parseFlags(body);
  if (typeof flags === 'string') return res.status(400).json({ error: flags });
  const input: DishInput = { ...flags };

  if (body.category !== undefined) {
    if (!isCategory(body.category)) return res.status(400).json({ error: CATEGORY_ERROR });
    input.category = body.category;
  }
  if (body.name !== undefined) {
    const name = parseName(body.name, input.category);
    if (!name) return res.status(400).json({ error: nameError(input.category) });
    input.name = name;
  }
  if (Object.keys(input).length === 0) {
    return res.status(400).json({ error: 'Nada para alterar' });
  }

  try {
    return res.json(await dishesService.updateDish(req.params.id as string, input));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

import { Request, Response } from 'express';
import * as dishesService from '../services/dishes.service';
import * as menuService from '../services/menu.service';
import { CreateMenuEntryInput, MenuSettings } from '../types/menu';
import { handleServiceError } from '../utils/service-error';
import {
  isValidDate,
  isValidMeal,
  isValidMenuItemFlags,
  isValidNutritionInfo,
  normalizeFixedItems,
  optionalShortText,
} from '../utils/validation';

// Limites de sanidade dos textos do cardápio (colunas text sem check no SQL).
const MAX_DISH_LENGTH = 200;
const MAX_SIDES_LENGTH = 500;
// Itens fixos — a lista padrão (sql/015) e a ajustada por refeição (sql/016)
// têm os mesmos limites
const MAX_FIXED_ITEMS = 20;
const MAX_FIXED_ITEM_LENGTH = 60;
const FIXED_ITEMS_ERROR = `fixedItems deve ser uma lista de até ${MAX_FIXED_ITEMS} textos de até ${MAX_FIXED_ITEM_LENGTH} caracteres`;
const MAX_NUTRITIONIST_LENGTH = 120;
const MAX_NOTICE_LENGTH = 300;
// Lote: duas semanas inteiras (7 dias × 3 refeições × 2) é o máximo que o
// painel manda de uma vez.
const MAX_BULK_ENTRIES = 42;

// Valida e normaliza o payload de uma refeição (POST /menu e cada item de
// POST /menu/bulk) — a mesma regra nos dois caminhos.
function parseMenuEntry(body: unknown): { value: CreateMenuEntryInput } | { error: string } {
  const {
    date,
    meal,
    mainDish,
    sides,
    garnish,
    salads,
    dessert,
    itemFlags,
    fixedItems,
    nutritionInfo,
  } = (body ?? {}) as Record<string, unknown>;

  if (!isValidDate(date)) {
    return { error: 'date é obrigatório no formato YYYY-MM-DD' };
  }

  if (!isValidMeal(meal)) {
    return { error: "meal é obrigatório e deve ser 'cafe', 'almoco' ou 'jantar'" };
  }

  const normalizedMainDish = typeof mainDish === 'string' ? mainDish.trim() : '';
  if (!normalizedMainDish || normalizedMainDish.length > MAX_DISH_LENGTH) {
    return { error: `mainDish é obrigatório (até ${MAX_DISH_LENGTH} caracteres)` };
  }

  // sides/dessert chegavam sem validação: um número ou objeto no body ia
  // direto pro Postgres (coluna text) e virava 500
  const normalizedSides = optionalShortText(sides, MAX_SIDES_LENGTH);
  if (normalizedSides === undefined) {
    return { error: `sides deve ser um texto de até ${MAX_SIDES_LENGTH} caracteres` };
  }
  const normalizedGarnish = optionalShortText(garnish, MAX_DISH_LENGTH);
  if (normalizedGarnish === undefined) {
    return { error: `garnish deve ser um texto de até ${MAX_DISH_LENGTH} caracteres` };
  }
  const normalizedSalads = optionalShortText(salads, MAX_DISH_LENGTH);
  if (normalizedSalads === undefined) {
    return { error: `salads deve ser um texto de até ${MAX_DISH_LENGTH} caracteres` };
  }
  const normalizedDessert = optionalShortText(dessert, MAX_DISH_LENGTH);
  if (normalizedDessert === undefined) {
    return { error: `dessert deve ser um texto de até ${MAX_DISH_LENGTH} caracteres` };
  }

  if (itemFlags != null && !isValidMenuItemFlags(itemFlags)) {
    return {
      error:
        'itemFlags inválido: use main_dish { lactose, gluten } e/ou garnish { lactose, gluten, animal_origin }, todos booleanos',
    };
  }

  // ausente = usa a lista padrão (GET /menu/settings); lista = só nesta refeição
  const normalizedFixedItems = normalizeFixedItems(
    fixedItems,
    MAX_FIXED_ITEMS,
    MAX_FIXED_ITEM_LENGTH
  );
  if (normalizedFixedItems === undefined) {
    return { error: FIXED_ITEMS_ERROR };
  }

  if (nutritionInfo != null && !isValidNutritionInfo(nutritionInfo)) {
    return {
      error:
        'nutritionInfo inválido: use calorias, proteinas, carboidratos e gorduras (números >= 0) e alergenos (lista de textos)',
    };
  }

  return {
    value: {
      date,
      meal,
      mainDish: normalizedMainDish,
      sides: normalizedSides,
      garnish: normalizedGarnish,
      salads: normalizedSalads,
      dessert: normalizedDessert,
      itemFlags: itemFlags ?? null,
      fixedItems: normalizedFixedItems,
      nutritionInfo: nutritionInfo ?? null,
    },
  };
}

// RF03 — configurações públicas do cardápio (itens fixos, nutricionista, aviso).
export async function getSettings(_req: Request, res: Response) {
  try {
    return res.json(await menuService.getMenuSettings());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF01/RF02 — altera as configurações do cardápio. Só admin.
export async function updateSettings(req: Request, res: Response) {
  const { fixedItems, nutritionist, notice } = (req.body ?? {}) as Record<string, unknown>;

  // aqui a lista é obrigatória (é o padrão de todas as refeições)
  const normalizedFixedItems = Array.isArray(fixedItems)
    ? normalizeFixedItems(fixedItems, MAX_FIXED_ITEMS, MAX_FIXED_ITEM_LENGTH)
    : undefined;
  if (!normalizedFixedItems) {
    return res.status(400).json({ error: FIXED_ITEMS_ERROR });
  }

  const normalizedNutritionist = optionalShortText(nutritionist, MAX_NUTRITIONIST_LENGTH);
  if (normalizedNutritionist === undefined) {
    return res.status(400).json({
      error: `nutritionist deve ser um texto de até ${MAX_NUTRITIONIST_LENGTH} caracteres`,
    });
  }

  const normalizedNotice = optionalShortText(notice, MAX_NOTICE_LENGTH);
  if (normalizedNotice === undefined) {
    return res
      .status(400)
      .json({ error: `notice deve ser um texto de até ${MAX_NOTICE_LENGTH} caracteres` });
  }

  const settings: MenuSettings = {
    fixedItems: normalizedFixedItems,
    nutritionist: normalizedNutritionist ?? '',
    notice: normalizedNotice ?? '',
  };

  try {
    const saved = await menuService.updateMenuSettings(settings);
    // item fixo novo entra no catálogo de pratos (sql/028)
    await dishesService.registerDishes(dishesService.dishesOfMenu([], saved.fixedItems));
    return res.json(saved);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF01/RF02 — só admin pode cadastrar/atualizar cardápio (requireAdmin na rota,
// validado no backend, não só no frontend).
export async function create(req: Request, res: Response) {
  const parsed = parseMenuEntry(req.body);

  if ('error' in parsed) {
    return res.status(400).json({ error: parsed.error });
  }

  try {
    const entry = await menuService.upsertMenuEntry(parsed.value, req.user!.id);
    // prato digitado que não estava no catálogo passa a aparecer na lista
    await dishesService.registerDishes(dishesService.dishesOfMenu([parsed.value]));
    return res.status(201).json(entry);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF01/RF02 — cadastra/atualiza várias refeições de uma vez (a semana inteira
// no painel). Cada item passa pela mesma validação de POST /menu; um item
// inválido recusa o lote todo, apontando a posição.
export async function createMany(req: Request, res: Response) {
  const { entries } = (req.body ?? {}) as { entries?: unknown };

  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'entries deve ser uma lista com pelo menos 1 refeição' });
  }

  if (entries.length > MAX_BULK_ENTRIES) {
    return res
      .status(400)
      .json({ error: `entries aceita no máximo ${MAX_BULK_ENTRIES} refeições por vez` });
  }

  const inputs: CreateMenuEntryInput[] = [];
  const seen = new Set<string>();

  for (const [index, item] of entries.entries()) {
    const parsed = parseMenuEntry(item);
    if ('error' in parsed) {
      return res.status(400).json({ error: `entries[${index}]: ${parsed.error}` });
    }

    // a mesma refeição duas vezes no lote faria o upsert do Postgres falhar
    // ("cannot affect row a second time") — melhor um 400 claro
    const key = `${parsed.value.date}|${parsed.value.meal}`;
    if (seen.has(key)) {
      return res.status(400).json({
        error: `entries[${index}]: refeição repetida no lote (${parsed.value.meal} de ${parsed.value.date})`,
      });
    }
    seen.add(key);
    inputs.push(parsed.value);
  }

  try {
    const saved = await menuService.upsertMenuEntries(inputs, req.user!.id);
    await dishesService.registerDishes(dishesService.dishesOfMenu(inputs));
    return res.status(201).json(saved);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF03/RF04 — consulta pública (sem autenticação) do cardápio.
// ?date=YYYY-MM-DD consulta um dia específico; ?from=&to= consulta um intervalo
// (usado para popular a grade semanal).
export async function list(req: Request, res: Response) {
  const { date, from, to } = req.query;

  if (date !== undefined) {
    if (!isValidDate(date)) {
      return res.status(400).json({ error: 'date deve estar no formato YYYY-MM-DD' });
    }

    try {
      return res.json(await menuService.findMenuByDate(date));
    } catch (err) {
      return handleServiceError(res, err);
    }
  }

  if (from !== undefined || to !== undefined) {
    if (!isValidDate(from) || !isValidDate(to)) {
      return res
        .status(400)
        .json({ error: 'from e to são obrigatórios juntos, no formato YYYY-MM-DD' });
    }

    try {
      return res.json(await menuService.findMenuByRange(from, to));
    } catch (err) {
      return handleServiceError(res, err);
    }
  }

  return res.status(400).json({ error: 'Informe date=YYYY-MM-DD ou from=&to=YYYY-MM-DD' });
}

// RF15 — data/hora da última publicação de cardápio, pública (sem
// autenticação, igual ao GET /menu), usada pelo frontend pra saber quando
// mostrar o aviso de "novo cardápio publicado" sem baixar a lista inteira.
export async function latest(_req: Request, res: Response) {
  try {
    const updatedAt = await menuService.getLatestMenuUpdate();
    return res.json({ updatedAt });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// Remove uma entrada de cardápio. Só admin.
export async function remove(req: Request, res: Response) {
  // req.params tipa como string | string[] só por causa de padrões de rota
  // com múltiplos segmentos (ex.: "/:id*"); "/:id" sempre entrega um único
  // valor em tempo de execução.
  const id = req.params.id as string;

  try {
    const deleted = await menuService.deleteMenuEntry(id);

    if (!deleted) {
      return res.status(404).json({ error: 'Entrada de cardápio não encontrada' });
    }

    return res.status(204).send();
  } catch (err) {
    return handleServiceError(res, err);
  }
}

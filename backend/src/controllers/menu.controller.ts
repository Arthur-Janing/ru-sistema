import { Request, Response } from 'express';
import * as menuService from '../services/menu.service';
import { handleServiceError } from '../utils/service-error';
import {
  isValidDate,
  isValidMeal,
  isValidNutritionInfo,
  optionalShortText,
} from '../utils/validation';

// Limites de sanidade dos textos do cardápio (colunas text sem check no SQL).
const MAX_DISH_LENGTH = 200;
const MAX_SIDES_LENGTH = 500;

// RF01/RF02 — só admin pode cadastrar/atualizar cardápio (requireAdmin na rota,
// validado no backend, não só no frontend).
export async function create(req: Request, res: Response) {
  const { date, meal, mainDish, sides, dessert, nutritionInfo } = req.body ?? {};

  if (!isValidDate(date)) {
    return res.status(400).json({ error: 'date é obrigatório no formato YYYY-MM-DD' });
  }

  if (!isValidMeal(meal)) {
    return res
      .status(400)
      .json({ error: "meal é obrigatório e deve ser 'cafe', 'almoco' ou 'jantar'" });
  }

  const normalizedMainDish = typeof mainDish === 'string' ? mainDish.trim() : '';
  if (!normalizedMainDish || normalizedMainDish.length > MAX_DISH_LENGTH) {
    return res
      .status(400)
      .json({ error: `mainDish é obrigatório (até ${MAX_DISH_LENGTH} caracteres)` });
  }

  // sides/dessert chegavam sem validação: um número ou objeto no body ia
  // direto pro Postgres (coluna text) e virava 500
  const normalizedSides = optionalShortText(sides, MAX_SIDES_LENGTH);
  if (normalizedSides === undefined) {
    return res
      .status(400)
      .json({ error: `sides deve ser um texto de até ${MAX_SIDES_LENGTH} caracteres` });
  }
  const normalizedDessert = optionalShortText(dessert, MAX_DISH_LENGTH);
  if (normalizedDessert === undefined) {
    return res
      .status(400)
      .json({ error: `dessert deve ser um texto de até ${MAX_DISH_LENGTH} caracteres` });
  }

  if (nutritionInfo != null && !isValidNutritionInfo(nutritionInfo)) {
    return res.status(400).json({
      error:
        'nutritionInfo inválido: use calorias, proteinas, carboidratos e gorduras (números >= 0) e alergenos (lista de textos)',
    });
  }

  try {
    const entry = await menuService.upsertMenuEntry(
      {
        date,
        meal,
        mainDish: normalizedMainDish,
        sides: normalizedSides,
        dessert: normalizedDessert,
        nutritionInfo,
      },
      req.user!.id
    );
    return res.status(201).json(entry);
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

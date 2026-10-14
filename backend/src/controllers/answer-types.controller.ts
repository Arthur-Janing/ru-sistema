import { Request, Response } from 'express';
import * as answerTypesService from '../services/answer-types.service';
import { MAX_OPTIONS, MIN_OPTIONS, OptionInput } from '../services/answer-types.service';
import { handleServiceError } from '../utils/service-error';

// Tipos de resposta (escalas) e opções — só admin (requireAdmin na rota).
// Permite criar formatos de resposta novos sem mexer em código (RF05/RF12).

const NAME_MAX = 60;
const LABEL_MAX = 40;
// pontuação da opção: faixa generosa, com no máximo 2 casas decimais
const SCORE_LIMIT = 1000;

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= max ? trimmed : null;
}

function score(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (Math.abs(value) > SCORE_LIMIT) return null;
  return Math.round(value * 100) / 100;
}

function isPosition(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100000;
}

// Valida uma opção do body; devolve a mensagem de erro ou a opção normalizada.
function parseOption(
  raw: unknown
): { ok: true; option: OptionInput } | { ok: false; error: string } {
  const body = (raw ?? {}) as Record<string, unknown>;
  const label = text(body.label, LABEL_MAX);
  if (!label) {
    return { ok: false, error: `Cada opção precisa de um texto de 1 a ${LABEL_MAX} caracteres` };
  }
  const value = score(body.score);
  if (value === null) {
    return { ok: false, error: `A pontuação de "${label}" deve ser um número` };
  }
  if (body.negative !== undefined && typeof body.negative !== 'boolean') {
    return { ok: false, error: 'negative deve ser true ou false' };
  }
  return { ok: true, option: { label, score: value, negative: body.negative === true } };
}

export async function list(_req: Request, res: Response) {
  try {
    return res.json(await answerTypesService.listAnswerTypes());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function create(req: Request, res: Response) {
  const body = req.body ?? {};
  const name = text(body.name, NAME_MAX);
  if (!name) {
    return res.status(400).json({ error: `name é obrigatório (até ${NAME_MAX} caracteres)` });
  }
  if (
    !Array.isArray(body.options) ||
    body.options.length < MIN_OPTIONS ||
    body.options.length > MAX_OPTIONS
  ) {
    return res
      .status(400)
      .json({ error: `options deve ter de ${MIN_OPTIONS} a ${MAX_OPTIONS} opções` });
  }

  const options: OptionInput[] = [];
  const labels = new Set<string>();
  for (const raw of body.options) {
    const parsed = parseOption(raw);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const key = parsed.option.label.toLocaleLowerCase('pt-BR');
    if (labels.has(key)) {
      return res.status(400).json({ error: `Opção repetida: "${parsed.option.label}"` });
    }
    labels.add(key);
    options.push(parsed.option);
  }

  try {
    return res.status(201).json(await answerTypesService.createAnswerType({ name, options }));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function update(req: Request, res: Response) {
  const body = req.body ?? {};
  const changes: { name?: string; position?: number } = {};

  if (body.name !== undefined) {
    const name = text(body.name, NAME_MAX);
    if (!name)
      return res.status(400).json({ error: `name deve ter de 1 a ${NAME_MAX} caracteres` });
    changes.name = name;
  }
  if (body.position !== undefined) {
    if (!isPosition(body.position))
      return res.status(400).json({ error: 'position deve ser um inteiro >= 0' });
    changes.position = body.position;
  }
  if (Object.keys(changes).length === 0) {
    return res.status(400).json({ error: 'Nada para alterar' });
  }

  try {
    return res.json(await answerTypesService.updateAnswerType(String(req.params.id), changes));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function remove(req: Request, res: Response) {
  try {
    await answerTypesService.deleteAnswerType(String(req.params.id));
    return res.status(204).end();
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function createOption(req: Request, res: Response) {
  const parsed = parseOption(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });

  try {
    return res
      .status(201)
      .json(await answerTypesService.createOption(String(req.params.id), parsed.option));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function updateOption(req: Request, res: Response) {
  const body = req.body ?? {};
  const changes: answerTypesService.UpdateOptionInput = {};

  if (body.label !== undefined) {
    const label = text(body.label, LABEL_MAX);
    if (!label)
      return res.status(400).json({ error: `label deve ter de 1 a ${LABEL_MAX} caracteres` });
    changes.label = label;
  }
  if (body.score !== undefined) {
    const value = score(body.score);
    if (value === null) return res.status(400).json({ error: 'score deve ser um número' });
    changes.score = value;
  }
  for (const flag of ['negative', 'active'] as const) {
    if (body[flag] !== undefined) {
      if (typeof body[flag] !== 'boolean') {
        return res.status(400).json({ error: `${flag} deve ser true ou false` });
      }
      changes[flag] = body[flag];
    }
  }
  if (body.position !== undefined) {
    if (!isPosition(body.position))
      return res.status(400).json({ error: 'position deve ser um inteiro >= 0' });
    changes.position = body.position;
  }
  if (Object.keys(changes).length === 0) {
    return res.status(400).json({ error: 'Nada para alterar' });
  }

  try {
    return res.json(await answerTypesService.updateOption(String(req.params.optionId), changes));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function removeOption(req: Request, res: Response) {
  try {
    return res.json(await answerTypesService.deleteOption(String(req.params.optionId)));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

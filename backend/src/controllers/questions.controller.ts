import { Request, Response } from 'express';
import { hasPermission } from '../middleware/auth';
import * as questionsService from '../services/questions.service';
import { MAX_RETRO_DAYS } from '../services/questions.service';
import { handleServiceError } from '../utils/service-error';

// Gestão das perguntas, motivos e configurações da avaliação — aba
// Perguntas (requirePermission na rota). Permite ajustar a metodologia sem código.

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= max ? trimmed : null;
}

// id de tipo de resposta ou indicador: uuid; a existência é checada pela FK
// no banco
function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
}

function isPosition(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100000;
}

export async function list(_req: Request, res: Response) {
  try {
    return res.json(await questionsService.listQuestions(false));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// O indicador vem da lista (indicatorId); o nome é copiado pelo banco.
const DIMENSION_ERROR =
  'O indicador é escolhido da lista: envie indicatorId (id de um indicador de GET /questions/indicators)';

export async function create(req: Request, res: Response) {
  const body = req.body ?? {};
  const prompt = text(body.prompt, 200);

  if (typeof body.code !== 'string' || !/^[a-z0-9_]{2,40}$/.test(body.code)) {
    return res
      .status(400)
      .json({ error: 'code deve ter de 2 a 40 letras minúsculas, números ou _ (ex.: sobremesa)' });
  }
  if (body.dimension !== undefined) return res.status(400).json({ error: DIMENSION_ERROR });
  if (!isId(body.indicatorId)) {
    return res.status(400).json({ error: 'indicatorId é obrigatório (id de um indicador)' });
  }
  if (!prompt) return res.status(400).json({ error: 'prompt é obrigatório (até 200 caracteres)' });
  if (!isId(body.answerTypeId)) {
    return res
      .status(400)
      .json({ error: 'answerTypeId é obrigatório (id de um tipo de resposta)' });
  }
  if (body.position !== undefined && !isPosition(body.position)) {
    return res.status(400).json({ error: 'position deve ser um inteiro >= 0' });
  }

  const reasons: string[] = [];
  if (body.reasons !== undefined) {
    if (!Array.isArray(body.reasons) || body.reasons.length > 20) {
      return res.status(400).json({ error: 'reasons deve ser uma lista de até 20 textos' });
    }
    for (const reason of body.reasons) {
      const label = text(reason, 80);
      if (!label)
        return res.status(400).json({ error: 'Cada motivo deve ter de 1 a 80 caracteres' });
      reasons.push(label);
    }
  }

  try {
    const question = await questionsService.createQuestion({
      code: body.code,
      indicatorId: body.indicatorId,
      prompt,
      answerTypeId: body.answerTypeId,
      required: body.required === true,
      position: body.position ?? 1000,
      reasons,
    });
    return res.status(201).json(question);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function update(req: Request, res: Response) {
  const body = req.body ?? {};
  const changes: questionsService.UpdateQuestionInput = {};

  if (body.dimension !== undefined) return res.status(400).json({ error: DIMENSION_ERROR });
  if (body.indicatorId !== undefined) {
    if (!isId(body.indicatorId)) {
      return res.status(400).json({ error: 'indicatorId deve ser o id de um indicador' });
    }
    changes.indicatorId = body.indicatorId;
  }
  if (body.prompt !== undefined) {
    const prompt = text(body.prompt, 200);
    if (!prompt) return res.status(400).json({ error: 'prompt deve ter de 1 a 200 caracteres' });
    changes.prompt = prompt;
  }
  if (body.answerTypeId !== undefined) {
    if (!isId(body.answerTypeId)) {
      return res.status(400).json({ error: 'answerTypeId deve ser o id de um tipo de resposta' });
    }
    changes.answerTypeId = body.answerTypeId;
  }
  for (const flag of ['required', 'active'] as const) {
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
  if (body.code !== undefined) {
    return res.status(400).json({
      error: 'code não pode ser alterado — crie uma nova pergunta e desative esta',
    });
  }

  try {
    return res.json(await questionsService.updateQuestion(String(req.params.id), changes));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function createReason(req: Request, res: Response) {
  const label = text(req.body?.label, 80);
  const position = req.body?.position;

  if (!label) return res.status(400).json({ error: 'label é obrigatório (até 80 caracteres)' });
  if (position !== undefined && !isPosition(position)) {
    return res.status(400).json({ error: 'position deve ser um inteiro >= 0' });
  }

  try {
    const question = await questionsService.createReason(String(req.params.id), label, position);
    return res.status(201).json(question);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function updateReason(req: Request, res: Response) {
  const body = req.body ?? {};
  const changes: { label?: string; position?: number; active?: boolean } = {};

  if (body.label !== undefined) {
    const label = text(body.label, 80);
    if (!label) return res.status(400).json({ error: 'label deve ter de 1 a 80 caracteres' });
    changes.label = label;
  }
  if (body.position !== undefined) {
    if (!isPosition(body.position))
      return res.status(400).json({ error: 'position deve ser um inteiro >= 0' });
    changes.position = body.position;
  }
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean')
      return res.status(400).json({ error: 'active deve ser true ou false' });
    changes.active = body.active;
  }
  if (Object.keys(changes).length === 0) {
    return res.status(400).json({ error: 'Nada para alterar' });
  }

  try {
    return res.json(await questionsService.updateReason(String(req.params.reasonId), changes));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// ---------- Indicadores (sql/028) ----------

const INDICATOR_NAME_ERROR = 'name deve ter de 1 a 60 caracteres';

// espaços repetidos viram um só: "Limpeza  das mesas" = "Limpeza das mesas"
function indicatorName(value: unknown): string | null {
  const name = text(value, 60);
  return name ? name.replace(/\s+/g, ' ') : null;
}

export async function listIndicators(_req: Request, res: Response) {
  try {
    return res.json(await questionsService.listIndicators());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function createIndicator(req: Request, res: Response) {
  const name = indicatorName(req.body?.name);
  if (!name) return res.status(400).json({ error: INDICATOR_NAME_ERROR });

  try {
    return res.status(201).json(await questionsService.createIndicator(name));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function updateIndicator(req: Request, res: Response) {
  const body = req.body ?? {};
  const changes: { name?: string; position?: number; active?: boolean } = {};

  if (body.name !== undefined) {
    const name = indicatorName(body.name);
    if (!name) return res.status(400).json({ error: INDICATOR_NAME_ERROR });
    changes.name = name;
  }
  if (body.position !== undefined) {
    if (!isPosition(body.position))
      return res.status(400).json({ error: 'position deve ser um inteiro >= 0' });
    changes.position = body.position;
  }
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean')
      return res.status(400).json({ error: 'active deve ser true ou false' });
    changes.active = body.active;
  }
  if (Object.keys(changes).length === 0) {
    return res.status(400).json({ error: 'Nada para alterar' });
  }

  try {
    return res.json(await questionsService.updateIndicator(String(req.params.id), changes));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function getSettings(_req: Request, res: Response) {
  try {
    return res.json(await questionsService.getSettings());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// Atualização parcial: a aba Perguntas manda só retroDays, o dashboard só
// satisfactionTarget. O que não vier fica como está.
export async function updateSettings(req: Request, res: Response) {
  const { retroDays, satisfactionTarget } = req.body ?? {};

  if (retroDays === undefined && satisfactionTarget === undefined) {
    return res.status(400).json({ error: 'Informe retroDays e/ou satisfactionTarget' });
  }
  // a rota deixa entrar quem tem Dashboard ou Perguntas (RF12); cada campo
  // exige a aba onde ele é editado
  if (
    (retroDays !== undefined && !hasPermission(req.user, 'perguntas')) ||
    (satisfactionTarget !== undefined && !hasPermission(req.user, 'dashboard'))
  ) {
    return res.status(403).json({ error: 'Acesso negado a esta seção do painel' });
  }
  if (
    retroDays !== undefined &&
    (typeof retroDays !== 'number' ||
      !Number.isInteger(retroDays) ||
      retroDays < 0 ||
      retroDays > MAX_RETRO_DAYS)
  ) {
    return res
      .status(400)
      .json({ error: `retroDays deve ser um inteiro de 0 a ${MAX_RETRO_DAYS}` });
  }
  if (
    satisfactionTarget !== undefined &&
    (typeof satisfactionTarget !== 'number' ||
      !Number.isInteger(satisfactionTarget) ||
      satisfactionTarget < 0 ||
      satisfactionTarget > 100)
  ) {
    return res.status(400).json({ error: 'satisfactionTarget deve ser um inteiro de 0 a 100' });
  }

  try {
    const current = await questionsService.getSettings();
    return res.json(
      await questionsService.updateSettings({
        retroDays: retroDays ?? current.retroDays,
        satisfactionTarget: satisfactionTarget ?? current.satisfactionTarget,
      })
    );
  } catch (err) {
    return handleServiceError(res, err);
  }
}

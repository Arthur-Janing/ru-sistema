import { Request, Response } from 'express';
import { hasPermission } from '../middleware/auth';
import * as themesService from '../services/comment-themes.service';
import { handleServiceError } from '../utils/service-error';
import { normalizeText } from '../utils/themes';
import { parseFilters } from './evaluations.controller';

const MAX_KEYWORDS = 40;
const KEYWORD_LENGTH = { min: 2, max: 40 };
const LABEL_LENGTH = { min: 2, max: 40 };

function parseLabel(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const label = value.trim().replace(/\s+/g, ' ');
  return label.length >= LABEL_LENGTH.min && label.length <= LABEL_LENGTH.max ? label : undefined;
}

// Normaliza como o texto dos comentários (minúsculas, sem acento), tira
// repetidas e confere tamanho e quantidade.
function parseKeywords(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((k) => typeof k === 'string')) return undefined;
  const keywords = [...new Set(value.map((k: string) => normalizeText(k)).filter(Boolean))];
  if (keywords.length === 0 || keywords.length > MAX_KEYWORDS) return undefined;
  const ok = keywords.every(
    (k) => k.length >= KEYWORD_LENGTH.min && k.length <= KEYWORD_LENGTH.max
  );
  return ok ? keywords : undefined;
}

const KEYWORDS_ERROR = `keywords deve ser uma lista de 1 a ${MAX_KEYWORDS} palavras ou frases de ${KEYWORD_LENGTH.min} a ${KEYWORD_LENGTH.max} letras`;
const LABEL_ERROR = `label deve ter de ${LABEL_LENGTH.min} a ${LABEL_LENGTH.max} caracteres`;

export async function list(_req: Request, res: Response) {
  try {
    return res.json(await themesService.listThemes());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function create(req: Request, res: Response) {
  const { label, keywords } = (req.body ?? {}) as Record<string, unknown>;
  const parsedLabel = parseLabel(label);
  if (!parsedLabel) return res.status(400).json({ error: LABEL_ERROR });
  const parsedKeywords = parseKeywords(keywords);
  if (!parsedKeywords) return res.status(400).json({ error: KEYWORDS_ERROR });

  try {
    const theme = await themesService.createTheme({
      label: parsedLabel,
      keywords: parsedKeywords,
    });
    return res.status(201).json(theme);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function update(req: Request, res: Response) {
  const { label, keywords, active } = (req.body ?? {}) as Record<string, unknown>;
  const input: themesService.ThemeInput = {};

  if (label !== undefined) {
    const parsed = parseLabel(label);
    if (!parsed) return res.status(400).json({ error: LABEL_ERROR });
    input.label = parsed;
  }
  if (keywords !== undefined) {
    const parsed = parseKeywords(keywords);
    if (!parsed) return res.status(400).json({ error: KEYWORDS_ERROR });
    input.keywords = parsed;
  }
  if (active !== undefined) {
    if (typeof active !== 'boolean')
      return res.status(400).json({ error: 'active deve ser booleano' });
    input.active = active;
  }
  if (Object.keys(input).length === 0) {
    return res.status(400).json({ error: 'Nada para alterar' });
  }

  try {
    return res.json(await themesService.updateTheme(req.params.id as string, input));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF08/RF09 — temas do período (dashboard). Mesmo período e refeição dos
// filtros do painel; os trechos de exemplo só para quem lê comentários.
export async function report(req: Request, res: Response) {
  const filters = parseFilters(req.query);
  if (typeof filters === 'string') return res.status(400).json({ error: filters });

  try {
    return res.json(
      await themesService.themeReport(
        { from: filters.from, to: filters.to, meal: filters.meal },
        hasPermission(req.user, 'historico', 'denuncias')
      )
    );
  } catch (err) {
    return handleServiceError(res, err);
  }
}

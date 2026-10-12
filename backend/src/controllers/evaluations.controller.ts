import { Request, Response } from 'express';
import * as evaluationsService from '../services/evaluations.service';
import {
  EvaluationFilters,
  REPORT_TREATMENT_STATUSES,
  ReportTreatmentStatus,
} from '../types/evaluation';
import { addDays, todayInRuTimeZone } from '../utils/dates';
import { handleServiceError } from '../utils/service-error';
import { isValidDate, isValidMeal, optionalShortText } from '../utils/validation';

// Anotação do tratamento da denúncia (coluna treatment_note, check no SQL).
const MAX_TREATMENT_NOTE = 1000;

function isTreatmentStatus(value: unknown): value is ReportTreatmentStatus {
  return (
    typeof value === 'string' && (REPORT_TREATMENT_STATUSES as readonly string[]).includes(value)
  );
}

// Período padrão dos relatórios quando o painel não informa from/to.
const DEFAULT_PERIOD_DAYS = 30;
const MAX_PERIOD_DAYS = 366;

// Lê os filtros comuns de relatório/histórico/exportação da query string.
// Devolve uma mensagem de erro (400) ou os filtros normalizados.
export function parseFilters(query: Request['query']): EvaluationFilters | string {
  const today = todayInRuTimeZone();
  const to = query.to ?? today;

  // valida `to` antes de derivar `from` dele: addDays('abc') lançaria e a
  // requisição morria com a página de erro padrão em vez de um 400
  if (!isValidDate(to)) {
    return 'from e to devem estar no formato YYYY-MM-DD';
  }

  const from = query.from ?? addDays(to, -(DEFAULT_PERIOD_DAYS - 1));

  if (!isValidDate(from)) {
    return 'from e to devem estar no formato YYYY-MM-DD';
  }
  if (from > to) {
    return 'from deve ser anterior ou igual a to';
  }
  if (addDays(from, MAX_PERIOD_DAYS) < to) {
    return `O período máximo é de ${MAX_PERIOD_DAYS} dias`;
  }

  const filters: EvaluationFilters = { from, to };

  if (query.meal !== undefined && query.meal !== '') {
    if (!isValidMeal(query.meal)) return "meal deve ser 'cafe', 'almoco' ou 'jantar'";
    filters.meal = query.meal;
  }
  if (typeof query.questionId === 'string' && query.questionId !== '') {
    filters.questionId = query.questionId;
  }
  if (typeof query.reasonId === 'string' && query.reasonId !== '') {
    filters.reasonId = query.reasonId;
  }
  if (query.commentKind !== undefined && query.commentKind !== '') {
    if (query.commentKind !== 'comentario' && query.commentKind !== 'denuncia') {
      return "commentKind deve ser 'comentario' ou 'denuncia'";
    }
    filters.commentKind = query.commentKind;
  }
  if (query.treatmentStatus !== undefined && query.treatmentStatus !== '') {
    if (!isTreatmentStatus(query.treatmentStatus)) {
      return "treatmentStatus deve ser 'recebida', 'em_apuracao' ou 'resolvida'";
    }
    filters.treatmentStatus = query.treatmentStatus;
  }

  return filters;
}

// RF08 — resposta à denúncia: situação + anotação. Só admin. Só avaliações
// com comment_kind = 'denuncia' (404 para as demais).
export async function updateTreatment(req: Request, res: Response) {
  const id = req.params.id as string;
  const { status, note } = req.body ?? {};

  if (!isTreatmentStatus(status)) {
    return res
      .status(400)
      .json({ error: "status é obrigatório e deve ser 'recebida', 'em_apuracao' ou 'resolvida'" });
  }

  const normalizedNote = optionalShortText(note, MAX_TREATMENT_NOTE);
  if (normalizedNote === undefined) {
    return res
      .status(400)
      .json({ error: `note deve ser um texto de até ${MAX_TREATMENT_NOTE} caracteres` });
  }

  try {
    const treatment = await evaluationsService.updateTreatment(
      id,
      { status, note: normalizedNote },
      req.user!
    );
    return res.json(treatment);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// Formulário público: perguntas ativas, motivos e janela retroativa.
export async function form(_req: Request, res: Response) {
  try {
    return res.json(await evaluationsService.getForm());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF05–RF08, RF14 — envia uma avaliação. Pública (não exige login); se vier
// um token válido, a conta é usada só para barrar avaliação repetida.
export async function create(req: Request, res: Response) {
  const userId = await evaluationsService.resolveUserIdFromToken(req.headers.authorization);

  try {
    const created = await evaluationsService.submitEvaluation(req.body, userId, req.ip ?? '');
    return res.status(201).json(created);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF10/RF16 — histórico filtrável. Só admin.
export async function list(req: Request, res: Response) {
  const filters = parseFilters(req.query);
  if (typeof filters === 'string') return res.status(400).json({ error: filters });

  try {
    return res.json(await evaluationsService.listEvaluations(filters));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF09/RF11 — indicadores e recorrências. Só admin.
export async function report(req: Request, res: Response) {
  const filters = parseFilters(req.query);
  if (typeof filters === 'string') return res.status(400).json({ error: filters });

  try {
    return res.json(await evaluationsService.getReport(filters));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF08/LGPD — remove fotos com mais de 90 dias. Chamado por um job agendado
// (requireCleanupSecret na rota), não por uma pessoa logada.
export async function cleanupAttachments(_req: Request, res: Response) {
  try {
    const result = await evaluationsService.cleanupOldAttachments();
    return res.json(result);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF13 — exportação CSV com os mesmos filtros do painel. Só admin.
export async function exportCsv(req: Request, res: Response) {
  const filters = parseFilters(req.query);
  if (typeof filters === 'string') return res.status(400).json({ error: filters });

  try {
    const { csv, filename } = await evaluationsService.exportCsv(filters);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csv);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

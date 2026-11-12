import { Request, Response } from 'express';
import * as evaluationsService from '../services/evaluations.service';
import {
  EvaluationFilters,
  REPORT_CATEGORIES,
  REPORT_PRIORITIES,
  isTreatmentStatus,
  ReportCategory,
  ReportPriority,
  ReportUpdate,
} from '../types/evaluation';
import { addDays, todayInRuTimeZone } from '../utils/dates';
import { handleServiceError } from '../utils/service-error';
import { isValidDate, isValidMeal, optionalShortText } from '../utils/validation';

// Anotação do tratamento da denúncia (coluna treatment_note, check no SQL).
const MAX_TREATMENT_NOTE = 1000;

function isPriority(value: unknown): value is ReportPriority {
  return typeof value === 'string' && (REPORT_PRIORITIES as readonly string[]).includes(value);
}

function isCategory(value: unknown): value is ReportCategory {
  return typeof value === 'string' && (REPORT_CATEGORIES as readonly string[]).includes(value);
}

// id do admin responsável: uuid; se é admin mesmo, a RPC confere
function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
}

// Lê o corpo do PATCH /evaluations/:id/treatment. Campo ausente = não mexer;
// category/assigneeId null = limpar. Devolve a mensagem de erro (400) ou as
// mudanças normalizadas.
export function parseReportUpdate(body: unknown): ReportUpdate | string {
  const { status, priority, category, assigneeId, note } = (body ?? {}) as Record<string, unknown>;
  const update: ReportUpdate = {};

  if (status !== undefined) {
    if (!isTreatmentStatus(status)) {
      return "status deve ser 'recebida', 'em_apuracao' ou 'resolvida'";
    }
    update.status = status;
  }
  if (priority !== undefined) {
    if (!isPriority(priority)) return "priority deve ser 'baixa', 'media', 'alta' ou 'urgente'";
    update.priority = priority;
  }
  if (category !== undefined) {
    if (category !== null && !isCategory(category)) {
      return `category deve ser null ou um de: ${REPORT_CATEGORIES.join(', ')}`;
    }
    update.category = category;
  }
  if (assigneeId !== undefined) {
    if (assigneeId !== null && !isId(assigneeId)) {
      return 'assigneeId deve ser null ou o id de um administrador ou nutricionista';
    }
    update.assigneeId = assigneeId;
  }
  if (note !== undefined) {
    const normalizedNote = optionalShortText(note, MAX_TREATMENT_NOTE);
    if (normalizedNote === undefined) {
      return `note deve ser um texto de até ${MAX_TREATMENT_NOTE} caracteres`;
    }
    if (normalizedNote !== null) update.note = normalizedNote;
  }

  if (Object.keys(update).length === 0) {
    return 'Informe ao menos uma mudança: status, priority, category, assigneeId ou note';
  }
  return update;
}

// Período padrão dos relatórios quando o painel não informa from/to.
const DEFAULT_PERIOD_DAYS = 30;
const MAX_PERIOD_DAYS = 366;

// Lê os filtros comuns de relatório/histórico/exportação da query string.
// Devolve uma mensagem de erro (400) ou os filtros normalizados.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  // ids vão para a RPC do relatório (coluna uuid): texto qualquer é 400,
  // não um erro do banco
  if (typeof query.questionId === 'string' && query.questionId !== '') {
    if (!UUID.test(query.questionId)) return 'questionId deve ser o id de uma pergunta';
    filters.questionId = query.questionId;
  }
  if (typeof query.reasonId === 'string' && query.reasonId !== '') {
    if (!UUID.test(query.reasonId)) return 'reasonId deve ser o id de um motivo';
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

// RF08 — gestão da denúncia: situação, prioridade, categoria, responsável e
// anotação (cada mudança vira um evento na linha do tempo). Só admin. Só
// avaliações com comment_kind = 'denuncia' (404 para as demais).
export async function updateTreatment(req: Request, res: Response) {
  const id = req.params.id as string;
  const update = parseReportUpdate(req.body);
  if (typeof update === 'string') {
    return res.status(400).json({ error: update });
  }

  try {
    const treatment = await evaluationsService.updateTreatment(id, update, req.user!);
    return res.json(treatment);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF08/RF16 — linha do tempo de uma denúncia (quem fez o quê e quando). Só admin.
export async function reportEvents(req: Request, res: Response) {
  try {
    return res.json(await evaluationsService.listReportEvents(req.params.id as string));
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
    const { csv, filename, truncated } = await evaluationsService.exportCsv(filters);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    // período com mais avaliações que o teto do CSV: o painel avisa
    if (truncated) res.setHeader('X-Truncated', 'true');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csv);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF08/RF14 — quem denunciou acompanha pelo código recebido no envio.
// Pública (o código é a credencial), com limite de taxa na rota.
export async function track(req: Request, res: Response) {
  try {
    return res.json(await evaluationsService.trackReport(req.params.code));
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF08/RF16 — mural "você falou, nós fizemos" (público).
export async function improvements(_req: Request, res: Response) {
  try {
    return res.json(await evaluationsService.listImprovements());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// mesmo limite do check no SQL (sql/025)
const MAX_PUBLIC_RESPONSE = 600;
// mesmo limite do check no SQL (sql/033)
const MAX_PUBLIC_SUMMARY = 300;

// RF08 — resposta para quem denunciou e publicação no mural (aba Denúncias).
// O mural mostra a resposta junto com um resumo público do que foi relatado,
// escrito pelo painel — sem ele quem lê não sabe do que a resposta fala.
export async function updatePublicResponse(req: Request, res: Response) {
  const { response, summary, mural } = (req.body ?? {}) as Record<string, unknown>;

  const summaryText = optionalShortText(summary, MAX_PUBLIC_SUMMARY);
  if (summaryText === undefined) {
    return res
      .status(400)
      .json({ error: `summary deve ser um texto de até ${MAX_PUBLIC_SUMMARY} caracteres` });
  }

  const text = optionalShortText(response, MAX_PUBLIC_RESPONSE);
  if (text === undefined) {
    return res
      .status(400)
      .json({ error: `response deve ser um texto de até ${MAX_PUBLIC_RESPONSE} caracteres` });
  }
  if (mural !== undefined && typeof mural !== 'boolean') {
    return res.status(400).json({ error: 'mural deve ser true ou false' });
  }
  if (mural === true && !text) {
    return res.status(400).json({ error: 'Escreva a resposta antes de publicar no mural' });
  }

  try {
    const result = await evaluationsService.updatePublicResponse(req.params.id as string, {
      response: text || null,
      // sem o campo no body (app antigo em cache), o resumo salvo fica
      summary: summary === undefined ? undefined : summaryText || null,
      mural: mural === true,
    });
    return res.json(result);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

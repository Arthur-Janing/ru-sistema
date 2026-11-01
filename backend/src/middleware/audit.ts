import { NextFunction, Request, Response } from 'express';
import { recordAudit } from '../services/audit.service';
import { AuditAction } from '../types/audit';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// nenhum campo do painel tem senha ou token hoje; é a garantia para o dia
// em que alguém mandar um num body auditado
const SECRET_KEY = /senha|password|token|secret/i;
// jsonb aguenta muito mais; o maior body do painel (semana do cardápio em
// lote) fica bem abaixo disto
const MAX_DETAILS_LENGTH = 64_000;

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, SECRET_KEY.test(key) ? '[omitido]' : redact(v)])
    );
  }
  return value;
}

function hasKeys(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && Object.keys(value).length > 0;
}

function idOf(responseBody: unknown): string | null {
  const id = (responseBody as { id?: unknown } | null)?.id;
  return typeof id === 'string' && UUID.test(id) ? id : null;
}

// Alvo: o registro da URL (/:id, /options/:optionId...) ou, quando a ação
// cria um, o id que voltou na resposta.
function targetOf(req: Request, responseBody: unknown): string | null {
  const fromUrl = Object.values(req.params ?? {}).find(
    (v): v is string => typeof v === 'string' && UUID.test(v)
  );
  return fromUrl ?? idOf(responseBody);
}

// O que foi pedido: body (o que mudou) ou, na exportação, os filtros da URL.
function detailsOf(req: Request, responseBody: unknown): Record<string, unknown> {
  const details: Record<string, unknown> = {};
  if (hasKeys(req.params)) details.params = req.params;
  if (hasKeys(req.query)) details.query = redact(req.query);
  if (hasKeys(req.body)) details.body = redact(req.body);
  // criou algo dentro do alvo da URL (opção num tipo, motivo numa pergunta)
  const createdId = idOf(responseBody);
  if (createdId && createdId !== targetOf(req, responseBody)) details.createdId = createdId;

  const size = JSON.stringify(details).length;
  return size > MAX_DETAILS_LENGTH ? { truncated: true, size, params: details.params } : details;
}

export type AuditMiddleware = ((req: Request, res: Response, next: NextFunction) => void) & {
  auditAction: AuditAction;
};

/**
 * Registra no log do painel (admin_audit_log, aba Logs do super admin) a
 * ação desta rota quando ela dá certo (status < 400): quem, o quê, o alvo e
 * o que foi enviado. Usar depois de requireAuth/requirePermission:
 * requireAuth, requirePermission('cardapio'), audit('cardapio_salvo').
 *
 * Grava ANTES de a resposta terminar (segura o res.end até o insert): na
 * Vercel a função pode ser congelada assim que a resposta sai, e um insert
 * feito depois disso se perderia. Custa um insert a mais por escrita.
 * routes/audit.test.ts confere que nenhuma rota de escrita do painel fica
 * sem este middleware.
 */
export function audit(action: AuditAction): AuditMiddleware {
  const middleware = (req: Request, res: Response, next: NextFunction) => {
    let responseBody: unknown;
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      responseBody = body;
      return json(body);
    };

    const end = res.end.bind(res) as (...args: unknown[]) => Response;
    let recorded = false;
    res.end = ((...args: unknown[]) => {
      if (recorded || !req.user || res.statusCode >= 400) return end(...args);
      recorded = true;
      recordAudit(
        req.user.id,
        action,
        targetOf(req, responseBody),
        detailsOf(req, responseBody),
        req.user.name
      )
        .catch((err) => console.error(`Erro ao registrar auditoria (${action}):`, err))
        .finally(() => end(...args));
      return res;
    }) as Response['end'];

    next();
  };

  return Object.assign(middleware, { auditAction: action });
}

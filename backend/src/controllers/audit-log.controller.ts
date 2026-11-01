import { Request, Response } from 'express';
import * as auditService from '../services/audit.service';
import { AUDIT_ACTIONS, AuditAction } from '../types/audit';
import { handleServiceError } from '../utils/service-error';
import { isValidDate } from '../utils/validation';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isAuditAction(value: string): value is AuditAction {
  return (AUDIT_ACTIONS as readonly string[]).includes(value);
}

// RF12 / RNF Segurança — aba Logs do super admin. Filtros opcionais:
// ?from=&to= (YYYY-MM-DD), ?actions=a,b (códigos de types/audit.ts),
// ?actorId=<uuid>, ?limit= (até 200) e ?before=<id> para a próxima página.
export async function list(req: Request, res: Response) {
  const { from, to, actions, actorId, before, limit } = req.query;

  if (from !== undefined && !isValidDate(from)) {
    return res.status(400).json({ error: 'from deve estar no formato YYYY-MM-DD' });
  }
  if (to !== undefined && !isValidDate(to)) {
    return res.status(400).json({ error: 'to deve estar no formato YYYY-MM-DD' });
  }
  if (typeof from === 'string' && typeof to === 'string' && from > to) {
    return res.status(400).json({ error: 'from não pode ser depois de to' });
  }

  let actionList: AuditAction[] | undefined;
  if (actions !== undefined) {
    const codes = typeof actions === 'string' ? actions.split(',').filter(Boolean) : [];
    if (codes.length === 0 || !codes.every(isAuditAction)) {
      return res.status(400).json({ error: 'actions deve ser uma lista de ações conhecidas' });
    }
    actionList = codes as AuditAction[];
  }

  if (actorId !== undefined && (typeof actorId !== 'string' || !UUID.test(actorId))) {
    return res.status(400).json({ error: 'actorId deve ser o id de uma conta' });
  }

  const beforeId = before === undefined ? undefined : Number(before);
  if (beforeId !== undefined && (!Number.isInteger(beforeId) || beforeId < 1)) {
    return res.status(400).json({ error: 'before deve ser um id de entrada do log' });
  }

  const pageSize = limit === undefined ? DEFAULT_LIMIT : Number(limit);
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_LIMIT) {
    return res.status(400).json({ error: `limit deve ser um inteiro de 1 a ${MAX_LIMIT}` });
  }

  try {
    return res.json(
      await auditService.listAuditLog({
        from: from as string | undefined,
        to: to as string | undefined,
        actions: actionList,
        actorId: actorId as string | undefined,
        before: beforeId,
        limit: pageSize,
      })
    );
  } catch (err) {
    return handleServiceError(res, err);
  }
}

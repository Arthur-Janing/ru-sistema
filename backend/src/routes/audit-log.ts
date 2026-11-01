import { Router } from 'express';
import * as auditLogController from '../controllers/audit-log.controller';
import { requireAuth, requireSuperAdmin } from '../middleware/auth';

export const auditLogRouter = Router();

// RF12 / RNF Segurança — log de tudo o que foi feito no painel. Só o super
// admin (profiles.is_super_admin, sql/023): nem admin comum nem aba
// liberável — quem é auditado não lê nem filtra a própria trilha.
auditLogRouter.get('/', requireAuth, requireSuperAdmin, auditLogController.list);

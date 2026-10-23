import { Router } from 'express';
import * as questionsController from '../controllers/questions.controller';
import { requireAuth, requirePermission } from '../middleware/auth';

export const questionsRouter = Router();

// Perguntas, motivos e configurações da avaliação. O formulário público lê
// as perguntas ativas por GET /evaluations/form.
questionsRouter.use(requireAuth);

// Leitura: Dashboard, Histórico e Denúncias também usam as perguntas (filtros
// e rótulos), não só a aba Perguntas (RF12).
const canRead = requirePermission('dashboard', 'historico', 'denuncias', 'perguntas');
const canEdit = requirePermission('perguntas');
// retroDays é da aba Perguntas e satisfactionTarget do Dashboard: o
// controller confere a permissão de cada campo enviado.
const canUseSettings = requirePermission('dashboard', 'perguntas');

questionsRouter.get('/', canRead, questionsController.list);
questionsRouter.post('/', canEdit, questionsController.create);
questionsRouter.get('/settings', canUseSettings, questionsController.getSettings);
questionsRouter.put('/settings', canUseSettings, questionsController.updateSettings);
questionsRouter.patch('/reasons/:reasonId', canEdit, questionsController.updateReason);
questionsRouter.patch('/:id', canEdit, questionsController.update);
questionsRouter.post('/:id/reasons', canEdit, questionsController.createReason);

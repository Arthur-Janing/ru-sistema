import { Router } from 'express';
import * as questionsController from '../controllers/questions.controller';
import { requireAuth, requirePermission } from '../middleware/auth';
import { audit } from '../middleware/audit';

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
questionsRouter.post('/', canEdit, audit('pergunta_criada'), questionsController.create);
// lista de indicadores (sql/028): as perguntas escolhem o indicador dela
questionsRouter.get('/indicators', canRead, questionsController.listIndicators);
questionsRouter.post(
  '/indicators',
  canEdit,
  audit('indicador_criado'),
  questionsController.createIndicator
);
questionsRouter.patch(
  '/indicators/:id',
  canEdit,
  audit('indicador_alterado'),
  questionsController.updateIndicator
);
questionsRouter.get('/settings', canUseSettings, questionsController.getSettings);
questionsRouter.put(
  '/settings',
  canUseSettings,
  audit('avaliacao_config_alterada'),
  questionsController.updateSettings
);
questionsRouter.patch(
  '/reasons/:reasonId',
  canEdit,
  audit('motivo_alterado'),
  questionsController.updateReason
);
questionsRouter.patch('/:id', canEdit, audit('pergunta_alterada'), questionsController.update);
questionsRouter.post(
  '/:id/reasons',
  canEdit,
  audit('motivo_criado'),
  questionsController.createReason
);

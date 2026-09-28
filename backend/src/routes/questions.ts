import { Router } from 'express';
import * as questionsController from '../controllers/questions.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';

export const questionsRouter = Router();

// Perguntas, motivos e configurações da avaliação — tudo só admin. O
// formulário público lê as perguntas ativas por GET /evaluations/form.
questionsRouter.use(requireAuth, requireAdmin);

questionsRouter.get('/', questionsController.list);
questionsRouter.post('/', questionsController.create);
questionsRouter.get('/settings', questionsController.getSettings);
questionsRouter.put('/settings', questionsController.updateSettings);
questionsRouter.patch('/reasons/:reasonId', questionsController.updateReason);
questionsRouter.patch('/:id', questionsController.update);
questionsRouter.post('/:id/reasons', questionsController.createReason);

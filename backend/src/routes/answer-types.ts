import { Router } from 'express';
import * as answerTypesController from '../controllers/answer-types.controller';
import { requireAdmin, requireAuth } from '../middleware/auth';

export const answerTypesRouter = Router();

// RF05/RF12 — tipos de resposta (escalas) e suas opções: tudo só admin.
// O formulário público recebe as opções embutidas nas perguntas
// (GET /evaluations/form), não por aqui.
answerTypesRouter.use(requireAuth, requireAdmin);

answerTypesRouter.get('/', answerTypesController.list);
answerTypesRouter.post('/', answerTypesController.create);
answerTypesRouter.patch('/options/:optionId', answerTypesController.updateOption);
answerTypesRouter.delete('/options/:optionId', answerTypesController.removeOption);
answerTypesRouter.patch('/:id', answerTypesController.update);
answerTypesRouter.delete('/:id', answerTypesController.remove);
answerTypesRouter.post('/:id/options', answerTypesController.createOption);

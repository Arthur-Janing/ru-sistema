import { Router } from 'express';
import * as answerTypesController from '../controllers/answer-types.controller';
import { requireAuth, requirePermission } from '../middleware/auth';

export const answerTypesRouter = Router();

// RF05/RF12 — tipos de resposta (escalas) e suas opções. Escrita só com a
// aba Perguntas; a leitura acompanha a de GET /questions (o painel carrega os
// dois juntos). O formulário público recebe as opções embutidas nas
// perguntas (GET /evaluations/form), não por aqui.
answerTypesRouter.use(requireAuth);

answerTypesRouter.get(
  '/',
  requirePermission('dashboard', 'historico', 'denuncias', 'perguntas'),
  answerTypesController.list
);

answerTypesRouter.use(requirePermission('perguntas'));
answerTypesRouter.post('/', answerTypesController.create);
answerTypesRouter.patch('/options/:optionId', answerTypesController.updateOption);
answerTypesRouter.delete('/options/:optionId', answerTypesController.removeOption);
answerTypesRouter.patch('/:id', answerTypesController.update);
answerTypesRouter.delete('/:id', answerTypesController.remove);
answerTypesRouter.post('/:id/options', answerTypesController.createOption);

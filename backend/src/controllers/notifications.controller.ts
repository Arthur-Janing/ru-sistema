import { Request, Response } from 'express';
import * as notificationsService from '../services/notifications.service';
import { parseNotificationInput, parsePushSubscription } from '../utils/notifications';
import { handleServiceError } from '../utils/service-error';

// RF15 Notificações. Leitura dos avisos e inscrição do aparelho são públicas
// (o app não exige login para o público, RF14); escrever, listar o histórico
// e remover avisos é só admin (requireAdmin na rota).

export async function listActive(_req: Request, res: Response) {
  try {
    return res.json(await notificationsService.listActiveNotifications());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function listAll(_req: Request, res: Response) {
  try {
    const [notifications, push] = await Promise.all([
      notificationsService.listAllNotifications(),
      notificationsService.getPushStatus(),
    ]);
    return res.json({ notifications, push });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function create(req: Request, res: Response) {
  const parsed = parseNotificationInput(req.body ?? {});
  if (parsed.error !== undefined) {
    return res.status(400).json({ error: parsed.error });
  }

  try {
    const notification = await notificationsService.createNotification(parsed.value, req.user!.id);
    return res.status(201).json(notification);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function remove(req: Request, res: Response) {
  try {
    await notificationsService.deleteNotification(String(req.params.id));
    return res.status(204).send();
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export function pushConfig(_req: Request, res: Response) {
  return res.json(notificationsService.getPushConfig());
}

export async function subscribe(req: Request, res: Response) {
  const parsed = parsePushSubscription(req.body);
  if (parsed.error !== undefined) {
    return res.status(400).json({ error: parsed.error });
  }

  try {
    await notificationsService.savePushSubscription(parsed.value);
    return res.status(201).json({ subscribed: true });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

export async function unsubscribe(req: Request, res: Response) {
  const endpoint = req.body?.endpoint;
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > 1000) {
    return res.status(400).json({ error: 'endpoint é obrigatório' });
  }

  try {
    await notificationsService.deletePushSubscription(endpoint);
    return res.status(204).send();
  } catch (err) {
    return handleServiceError(res, err);
  }
}

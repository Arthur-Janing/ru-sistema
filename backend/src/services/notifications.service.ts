import { supabase } from '../lib/supabase';
import { getVapidPublicKey, isPushConfigured, PushTarget, sendPush } from '../lib/webPush';
import {
  AdminNotification,
  CreateNotificationInput,
  PublicNotification,
  PushSubscriptionInput,
} from '../types/notification';
import { INVALID_ID, ServiceError } from '../utils/service-error';

// RF15 Notificações — o admin escreve um aviso; ele aparece na central de
// avisos do app (GET /notifications, polling do frontend) e é disparado como
// push para os aparelhos que ativaram. Nada aqui guarda quem recebeu (RF14).

const NOTIFICATION_COLUMNS =
  'id, title, body, priority, action, created_at, expires_at, push_sent, push_failed, profiles(name)';

// Aviso sem validade sai da central depois desse tempo, para ela não virar
// um arquivo morto de recados antigos.
const PUBLIC_WINDOW_DAYS = 30;
const PUBLIC_LIMIT = 20;
const ADMIN_LIMIT = 100;

// Push: envios em paralelo por lote (não abre centenas de conexões de uma vez)
// e por quanto tempo o serviço de push guarda a mensagem se o aparelho estiver
// desligado (o máximo que os serviços aceitam fica perto de 4 semanas).
const PUSH_BATCH_SIZE = 50;
const SUBSCRIPTIONS_PAGE_SIZE = 1000;
const DEFAULT_PUSH_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_PUSH_TTL_SECONDS = 28 * 24 * 60 * 60;

interface NotificationRow {
  id: string;
  title: string;
  body: string;
  priority: PublicNotification['priority'];
  action: PublicNotification['action'];
  created_at: string;
  expires_at: string | null;
  push_sent: number;
  push_failed: number;
  profiles: { name: string } | null;
}

function toPublic(row: NotificationRow): PublicNotification {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    priority: row.priority,
    action: row.action,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

function toAdmin(row: NotificationRow): AdminNotification {
  return {
    ...toPublic(row),
    createdByName: row.profiles?.name ?? null,
    pushSent: row.push_sent,
    pushFailed: row.push_failed,
  };
}

/** Avisos em vigor, mais novos primeiro — o que a central do app mostra. */
export async function listActiveNotifications(
  now: Date = new Date()
): Promise<PublicNotification[]> {
  const since = new Date(now.getTime() - PUBLIC_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  // Com "exibir até", vale até essa data (mesmo depois de 30 dias); sem data,
  // os últimos PUBLIC_WINDOW_DAYS. Antes o corte de 30 dias valia para todos e
  // um aviso com validade mais longa sumia do sino antes da data escolhida.
  const { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_COLUMNS)
    .or(
      `expires_at.gt.${now.toISOString()},and(expires_at.is.null,created_at.gte.${since.toISOString()})`
    )
    .order('created_at', { ascending: false })
    .limit(PUBLIC_LIMIT);

  if (error) {
    console.error('Erro ao listar avisos:', error);
    throw new ServiceError(500, 'Não foi possível carregar os avisos');
  }

  return ((data ?? []) as unknown as NotificationRow[]).map(toPublic);
}

/** Histórico completo para o admin, inclusive avisos vencidos. */
export async function listAllNotifications(): Promise<AdminNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(ADMIN_LIMIT);

  if (error) {
    console.error('Erro ao listar histórico de avisos:', error);
    throw new ServiceError(500, 'Não foi possível carregar o histórico de avisos');
  }

  return ((data ?? []) as unknown as NotificationRow[]).map(toAdmin);
}

export interface PushStatus {
  enabled: boolean;
  subscribers: number;
}

export async function getPushStatus(): Promise<PushStatus> {
  const { count, error } = await supabase
    .from('push_subscriptions')
    .select('id', { count: 'exact', head: true });

  if (error) {
    console.error('Erro ao contar inscrições push:', error);
    throw new ServiceError(500, 'Não foi possível carregar as inscrições de push');
  }

  return { enabled: isPushConfigured(), subscribers: count ?? 0 };
}

export function getPushConfig(): { enabled: boolean; publicKey: string | null } {
  return { enabled: isPushConfigured(), publicKey: getVapidPublicKey() };
}

/**
 * Grava o aviso e dispara o push. O aviso fica salvo mesmo se o push falhar
 * (a central do app é o canal garantido; o push é o "toque" no aparelho).
 */
export async function createNotification(
  input: CreateNotificationInput,
  createdById: string,
  now: Date = new Date()
): Promise<AdminNotification> {
  const { data, error } = await supabase
    .from('notifications')
    .insert({
      title: input.title,
      body: input.body,
      priority: input.priority,
      action: input.action,
      expires_at: input.expiresAt,
      created_by_id: createdById,
    })
    .select(NOTIFICATION_COLUMNS)
    .single();

  if (error || !data) {
    console.error('Erro ao gravar aviso:', error);
    throw new ServiceError(500, 'Não foi possível salvar o aviso');
  }

  const notification = toAdmin(data as unknown as NotificationRow);

  if (!isPushConfigured()) {
    return notification;
  }

  const result = await broadcastPush(notification, now);

  const { error: updateError } = await supabase
    .from('notifications')
    .update({ push_sent: result.sent, push_failed: result.failed })
    .eq('id', notification.id);

  if (updateError) {
    // o aviso já foi entregue; só o contador do histórico fica desatualizado
    console.error('Erro ao registrar resultado do push:', updateError);
  }

  return { ...notification, pushSent: result.sent, pushFailed: result.failed };
}

export function pushTtlSeconds(expiresAt: string | null, now: Date): number {
  if (!expiresAt) return DEFAULT_PUSH_TTL_SECONDS;
  const seconds = Math.floor((new Date(expiresAt).getTime() - now.getTime()) / 1000);
  return Math.min(Math.max(seconds, 0), MAX_PUSH_TTL_SECONDS);
}

// Conteúdo que o service worker do frontend recebe (public/push-sw.js).
export function pushPayload(notification: PublicNotification): string {
  return JSON.stringify({
    id: notification.id,
    title: notification.title,
    body: notification.body,
    priority: notification.priority,
    url: notification.action ? `/?aba=${notification.action}` : '/',
  });
}

async function loadSubscriptions(): Promise<PushTarget[]> {
  const targets: PushTarget[] = [];

  for (let from = 0; ; from += SUBSCRIPTIONS_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')
      .order('created_at', { ascending: true })
      .range(from, from + SUBSCRIPTIONS_PAGE_SIZE - 1);

    if (error) {
      console.error('Erro ao carregar inscrições push:', error);
      throw new ServiceError(500, 'Aviso salvo, mas não foi possível carregar os aparelhos');
    }

    const page = (data ?? []) as PushTarget[];
    targets.push(...page);
    if (page.length < SUBSCRIPTIONS_PAGE_SIZE) return targets;
  }
}

async function broadcastPush(
  notification: PublicNotification,
  now: Date
): Promise<{ sent: number; failed: number }> {
  const targets = await loadSubscriptions();
  const payload = pushPayload(notification);
  const options = {
    ttl: pushTtlSeconds(notification.expiresAt, now),
    urgency: notification.priority === 'importante' ? ('high' as const) : ('normal' as const),
    topic: notification.id.replace(/-/g, ''),
  };

  let sent = 0;
  let failed = 0;
  const gone: string[] = [];

  for (let i = 0; i < targets.length; i += PUSH_BATCH_SIZE) {
    const batch = targets.slice(i, i + PUSH_BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map((target) => sendPush(target, payload, options))
    );

    results.forEach((result, index) => {
      if (result.status === 'fulfilled' && result.value === 'sent') {
        sent += 1;
      } else if (result.status === 'fulfilled') {
        gone.push(batch[index].endpoint);
      } else {
        failed += 1;
        console.error('Falha ao enviar push:', result.reason);
      }
    });
  }

  if (gone.length > 0) {
    // aparelho que desinstalou o app ou revogou a permissão: não adianta
    // tentar de novo no próximo aviso
    const { error } = await supabase.from('push_subscriptions').delete().in('endpoint', gone);
    if (error) console.error('Erro ao limpar inscrições expiradas:', error);
  }

  return { sent, failed };
}

export async function deleteNotification(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('notifications')
    .delete()
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Aviso não encontrado');
    console.error('Erro ao remover aviso:', error);
    throw new ServiceError(500, 'Não foi possível remover o aviso');
  }
  if (!data) {
    throw new ServiceError(404, 'Aviso não encontrado');
  }
}

// ---------- Inscrições de aparelhos ----------

export async function savePushSubscription(subscription: PushSubscriptionInput): Promise<void> {
  if (!isPushConfigured()) {
    throw new ServiceError(503, 'Notificações no aparelho não estão disponíveis no momento');
  }

  // upsert pelo endpoint: o mesmo aparelho reinscrito (ex.: chaves renovadas
  // pelo navegador) atualiza a linha em vez de duplicar
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' }
  );

  if (error) {
    console.error('Erro ao salvar inscrição push:', error);
    throw new ServiceError(500, 'Não foi possível ativar as notificações neste aparelho');
  }
}

export async function deletePushSubscription(endpoint: string): Promise<void> {
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);

  if (error) {
    console.error('Erro ao remover inscrição push:', error);
    throw new ServiceError(500, 'Não foi possível desativar as notificações neste aparelho');
  }
}

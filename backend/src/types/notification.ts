// Tipos ligados às notificações (RF15). Espelham as tabelas notifications e
// push_subscriptions (ver sql/011_create_notifications.sql).

export type NotificationPriority = 'normal' | 'importante';

// Aba do app aberta ao tocar no aviso.
export type NotificationAction = 'cardapio' | 'avaliar';

// O que o público vê em GET /notifications.
export interface PublicNotification {
  id: string;
  title: string;
  body: string;
  priority: NotificationPriority;
  action: NotificationAction | null;
  createdAt: string;
  expiresAt: string | null;
}

// O que o admin vê no histórico: inclui autoria e o resultado do push.
export interface AdminNotification extends PublicNotification {
  createdByName: string | null;
  pushSent: number;
  pushFailed: number;
}

export interface CreateNotificationInput {
  title: string;
  body: string;
  priority: NotificationPriority;
  action: NotificationAction | null;
  expiresAt: string | null;
}

// Inscrição devolvida por PushManager.subscribe() no navegador.
export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

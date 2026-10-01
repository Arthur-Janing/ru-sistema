import {
  CreateNotificationInput,
  NotificationAction,
  NotificationPriority,
  PushSubscriptionInput,
} from '../types/notification';
import { todayInRuTimeZone } from './dates';
import { isValidDate } from './validation';

// Validação de input das notificações (RF15) — funções puras, sem Supabase,
// para o controller usar e os testes cobrirem sem mock.

export const MAX_TITLE_LENGTH = 80;
export const MAX_BODY_LENGTH = 500;

const PRIORITIES: NotificationPriority[] = ['normal', 'importante'];
const ACTIONS: NotificationAction[] = ['cardapio', 'avaliar'];

type Parsed<T> = { value: T; error?: undefined } | { value?: undefined; error: string };

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= max ? trimmed : null;
}

/**
 * "Exibir até" chega como dia (YYYY-MM-DD) e vale até o fim desse dia no
 * horário do RU. Brasília não tem mais horário de verão (desde 2019), então
 * o deslocamento fixo -03:00 é exato.
 */
export function endOfRuDay(date: string): string {
  return new Date(`${date}T23:59:59.999-03:00`).toISOString();
}

export function parseNotificationInput(
  body: Record<string, unknown>,
  now: Date = new Date()
): Parsed<CreateNotificationInput> {
  const title = text(body.title, MAX_TITLE_LENGTH);
  const message = text(body.body, MAX_BODY_LENGTH);

  if (!title) return { error: `title é obrigatório (até ${MAX_TITLE_LENGTH} caracteres)` };
  if (!message) return { error: `body é obrigatório (até ${MAX_BODY_LENGTH} caracteres)` };

  const priority = body.priority ?? 'normal';
  if (!PRIORITIES.includes(priority as NotificationPriority)) {
    return { error: "priority deve ser 'normal' ou 'importante'" };
  }

  const action = body.action ?? null;
  if (action !== null && !ACTIONS.includes(action as NotificationAction)) {
    return { error: "action deve ser 'cardapio', 'avaliar' ou null" };
  }

  let expiresAt: string | null = null;
  if (body.expiresOn != null) {
    if (!isValidDate(body.expiresOn)) {
      return { error: 'expiresOn deve estar no formato YYYY-MM-DD' };
    }
    if (body.expiresOn < todayInRuTimeZone(now)) {
      return { error: 'expiresOn não pode ser um dia que já passou' };
    }
    expiresAt = endOfRuDay(body.expiresOn);
  }

  return {
    value: {
      title,
      body: message,
      priority: priority as NotificationPriority,
      action: action as NotificationAction | null,
      expiresAt,
    },
  };
}

// O backend faz POST para o endpoint que o navegador informou. Sem esta
// lista, qualquer um poderia inscrever uma URL arbitrária (inclusive interna)
// e usar o disparo do admin para fazer o servidor chamá-la (SSRF). Só os
// serviços de push dos navegadores reais são aceitos.
const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge (Android), Opera, Samsung Internet
  'android.googleapis.com', // endpoints antigos do Chrome
  'push.services.mozilla.com', // Firefox (updates.push.services.mozilla.com)
  'push.apple.com', // Safari / iOS com o app instalado (web.push.apple.com)
  'notify.windows.com', // Edge no Windows (*.notify.windows.com)
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }

  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) {
    return false;
  }

  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

// Chave pública P-256 não comprimida (65 bytes) e segredo de autenticação
// (16 bytes), ambos em base64url — formato fixo da especificação Web Push.
function isBase64UrlOfLength(value: unknown, bytes: number): value is string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return false;
  return Buffer.from(value, 'base64url').length === bytes;
}

export function parsePushSubscription(value: unknown): Parsed<PushSubscriptionInput> {
  const subscription = (value ?? {}) as { endpoint?: unknown; keys?: Record<string, unknown> };
  const { endpoint } = subscription;
  const p256dh = subscription.keys?.p256dh;
  const auth = subscription.keys?.auth;

  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !isAllowedPushEndpoint(endpoint)) {
    return { error: 'endpoint inválido: precisa ser o endereço de um serviço de push conhecido' };
  }
  if (!isBase64UrlOfLength(p256dh, 65) || !isBase64UrlOfLength(auth, 16)) {
    return { error: 'keys.p256dh e keys.auth são obrigatórios (base64url)' };
  }

  return { value: { endpoint, keys: { p256dh, auth } } };
}

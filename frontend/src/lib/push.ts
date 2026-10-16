import { api } from './api';

// RF15 — ativar/desativar notificações push neste aparelho (Web Push). A
// inscrição é feita pelo navegador com a chave pública VAPID do backend e
// enviada para a API, sem nenhuma identidade (RF14). O service worker que
// mostra a notificação é public/push-sw.js.

export type PushState =
  | 'unsupported' // navegador sem Web Push (ou iPhone sem o app instalado)
  | 'unavailable' // backend sem chaves VAPID: só avisos dentro do app
  | 'denied' // a pessoa bloqueou notificações para o site
  | 'subscribed'
  | 'unsubscribed';

interface PushConfig {
  enabled: boolean;
  publicKey: string | null;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

// No iPhone/iPad o Safari só oferece push com o app adicionado à Tela de
// Início — a tela usa isso para explicar por que o botão não aparece.
export function isIosBrowserTab(): boolean {
  if (typeof navigator === 'undefined') return false;
  // iPadOS 13+ se apresenta como Mac; o que o denuncia é a tela de toque
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches;
  return ios && !standalone;
}

/** Chave VAPID em base64url -> bytes, formato que PushManager.subscribe pede. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

let configPromise: Promise<PushConfig> | null = null;

function loadConfig(): Promise<PushConfig> {
  configPromise ??= api
    .get<PushConfig>('/notifications/push/config', { auth: false })
    .catch((err) => {
      configPromise = null; // tenta de novo na próxima vez
      throw err;
    });
  return configPromise;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function getPushState(): Promise<PushState> {
  if (!isPushSupported()) return 'unsupported';

  const config = await loadConfig();
  if (!config.enabled || !config.publicKey) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';

  return (await currentSubscription()) ? 'subscribed' : 'unsubscribed';
}

export async function subscribeToPush(): Promise<PushState> {
  // precisa vir de um clique: os navegadores bloqueiam o pedido automático.
  // Pedido antes de qualquer await — o Safari do iPhone pode perder o vínculo
  // com o toque se a permissão for pedida depois de esperar a rede. Quem chama
  // só oferece o botão com o push disponível (getPushState).
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'unsubscribed';

  const config = await loadConfig();
  if (!config.enabled || !config.publicKey) return 'unavailable';

  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(config.publicKey),
    }));

  try {
    await api.post('/notifications/push/subscriptions', subscription.toJSON(), { auth: false });
  } catch (err) {
    // backend não gravou: desfaz no navegador para o estado não mentir
    await subscription.unsubscribe().catch(() => {});
    throw err;
  }

  return 'subscribed';
}

export async function unsubscribeFromPush(): Promise<PushState> {
  const subscription = await currentSubscription();
  if (subscription) {
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    // se a API falhar, a inscrição morta é limpa no próximo envio (410 Gone)
    await api
      .delete('/notifications/push/subscriptions', { auth: false, body: { endpoint } })
      .catch(() => {});
  }
  return 'unsubscribed';
}

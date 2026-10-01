import webpush from 'web-push';

// Cliente Web Push (RF15). As chaves VAPID identificam este servidor perante
// os serviços de push dos navegadores (FCM, Mozilla, Apple, Windows): a
// pública vai para o navegador na inscrição, a privada assina cada envio e
// fica só aqui, como a service role key. Gerar uma vez com
// `npx web-push generate-vapid-keys` (ver backend/.env.example).
//
// Opcional de propósito: sem as chaves, o envio de avisos continua
// funcionando só dentro do app (central de avisos), e a opção de ativar no
// aparelho some do frontend (GET /notifications/push/config devolve
// enabled: false).

const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() ?? '';
const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? '';
// Contato exigido pela especificação (mailto: ou https:), usado pelos
// serviços de push se precisarem falar com quem envia.
const subject = process.env.VAPID_SUBJECT?.trim() ?? '';

let configured = false;

if (publicKey && privateKey && subject) {
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    configured = true;
  } catch (err) {
    // chave malformada não pode derrubar a API inteira — só desliga o push
    console.error('Chaves VAPID inválidas, push desativado:', err);
  }
}

export function isPushConfigured(): boolean {
  return configured;
}

export function getVapidPublicKey(): string | null {
  return configured ? publicKey : null;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushOptions {
  // segundos que o serviço de push guarda a mensagem se o aparelho estiver offline
  ttl: number;
  urgency: 'normal' | 'high';
  // envios com o mesmo tópico substituem o anterior ainda não entregue
  // (até 32 caracteres base64url)
  topic?: string;
}

/**
 * Envia um push. Devolve 'gone' quando o serviço responde que a inscrição
 * não existe mais (404/410 — app desinstalado, permissão revogada), para o
 * chamador apagar a inscrição; lança para qualquer outra falha.
 */
export async function sendPush(
  target: PushTarget,
  payload: string,
  options: PushOptions
): Promise<'sent' | 'gone'> {
  try {
    await webpush.sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      payload,
      { TTL: options.ttl, urgency: options.urgency, topic: options.topic, timeout: 10_000 }
    );
    return 'sent';
  } catch (err) {
    const statusCode = (err as { statusCode?: number }).statusCode;
    if (statusCode === 404 || statusCode === 410) return 'gone';
    throw err;
  }
}

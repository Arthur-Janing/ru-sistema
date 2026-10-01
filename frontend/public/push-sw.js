/* global self, clients */
// RF15 — notificações push no aparelho. Importado pelo service worker gerado
// pelo vite-plugin-pwa (workbox.importScripts em vite.config.ts), então roda
// mesmo com o app fechado. O conteúdo vem do backend
// (notifications.service.ts, pushPayload): { id, title, body, priority, url }.

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }

  const title = data.title || 'RU Sistema';

  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      lang: 'pt-BR',
      // mesmo aviso reenviado substitui o anterior em vez de empilhar
      tag: data.id || undefined,
      // aviso importante fica na tela até a pessoa interagir (onde suportado)
      requireInteraction: data.priority === 'importante',
      data: { url: data.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      // se o app já está aberto, reaproveita a aba em vez de abrir outra
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          return client
            .navigate(target)
            .then((c) => (c || client).focus())
            .catch(() => clients.openWindow(target));
        }
      }
      return clients.openWindow(target);
    })
  );
});

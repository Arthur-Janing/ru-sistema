import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { AppNotification } from '../types';

const STORAGE_KEY = 'ru_sistema_read_notifications';
const POLL_INTERVAL_MS = 60_000;

function loadReadIds(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

// RF15 — central de avisos enviados pelo admin. Mesmo esquema do aviso de
// cardápio (useMenuNotifications): polling de GET /notifications e o que já
// foi lido fica neste aparelho (localStorage), sem login e sem o backend
// saber quem leu o quê (RF14). Diferente do cardápio, um aviso em vigor
// aparece como não lido já na primeira visita: "RU fechado amanhã" interessa
// a quem acabou de chegar.
export function useNotifications() {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [readIds, setReadIds] = useState<string[]>(loadReadIds);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const list = await api.get<AppNotification[]>('/notifications', { auth: false });
        if (!cancelled) setNotifications(list);
      } catch {
        // falha de rede no polling não deve quebrar a tela — tenta de novo no próximo ciclo
      }
    }

    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  const markAllRead = useCallback(() => {
    // lista vazia (ainda carregando ou sem rede) não pode apagar o que já foi lido
    if (notifications.length === 0) return;
    // guarda só os ids ainda em vigor, para a lista não crescer para sempre
    const ids = notifications.map((n) => n.id);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // sem storage (aba anônima, bloqueio): vale só enquanto a página estiver aberta
    }
    setReadIds(ids);
  }, [notifications]);

  const unreadIds = notifications.filter((n) => !readIds.includes(n.id)).map((n) => n.id);

  return { notifications, unreadIds, unreadCount: unreadIds.length, markAllRead };
}

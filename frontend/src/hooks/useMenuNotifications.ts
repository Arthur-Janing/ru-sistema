import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';

const STORAGE_KEY = 'ru_sistema_last_seen_menu_update';
const POLL_INTERVAL_MS = 60_000;

interface LatestMenuUpdate {
  updatedAt: string | null;
}

// RF15 Notificações (in-app) — avisa quando um cardápio novo foi publicado.
// MVP: polling simples de GET /menu/latest comparado com o que já foi visto
// (guardado no localStorage). Push real via service worker fica fora do
// escopo do MVP (ver docs/requisitos-rastreabilidade.md).
export function useMenuNotifications() {
  const [hasNewMenu, setHasNewMenu] = useState(false);
  const [latestUpdate, setLatestUpdate] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const { updatedAt } = await api.get<LatestMenuUpdate>('/menu/latest', { auth: false });
        if (cancelled || !updatedAt) return;

        const lastSeen = localStorage.getItem(STORAGE_KEY);

        if (lastSeen === null) {
          // primeira visita: não há baseline pra comparar, só grava e segue
          localStorage.setItem(STORAGE_KEY, updatedAt);
          return;
        }

        if (updatedAt > lastSeen) {
          setLatestUpdate(updatedAt);
          setHasNewMenu(true);
        }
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

  const dismiss = useCallback(() => {
    if (latestUpdate) {
      try {
        localStorage.setItem(STORAGE_KEY, latestUpdate);
      } catch {
        // sem storage: o aviso some agora e pode voltar no próximo polling
      }
    }
    setHasNewMenu(false);
  }, [latestUpdate]);

  return { hasNewMenu, dismiss };
}

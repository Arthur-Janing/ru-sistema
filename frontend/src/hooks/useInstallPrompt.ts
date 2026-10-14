import { useCallback, useState, useSyncExternalStore } from 'react';
import { detectInstallGuide, isStandalone, type InstallGuide } from '../lib/install';

// PWA — convite para instalar o app na tela inicial.
//  - Chrome/Edge/Opera/Samsung disparam `beforeinstallprompt`: o evento é
//    guardado e o botão "Instalar" abre o diálogo nativo (modo 'prompt').
//  - Nos outros navegadores do celular (Firefox, todos do iPhone, navegador
//    embutido de outro app) o botão abre o passo a passo daquele navegador
//    (modo 'manual', ver lib/install.ts). No computador, só o modo 'prompt'.
// Dispensar esconde o banner por DISMISS_DAYS dias neste navegador.

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallMode = 'prompt' | 'manual';

const STORAGE_KEY = 'ru_sistema_install_dismissed_at';
const DISMISS_DAYS = 14;

// O evento pode chegar antes de o React montar, então é capturado no
// carregamento do módulo (fora do hook) e exposto via useSyncExternalStore.
interface InstallState {
  prompt: BeforeInstallPromptEvent | null;
  installed: boolean;
}
let state: InstallState = { prompt: null, installed: false };
const listeners = new Set<() => void>();

function setState(next: Partial<InstallState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    // segura o mini-infobar do Chrome; o app mostra o próprio banner
    e.preventDefault();
    setState({ prompt: e as BeforeInstallPromptEvent, installed: false });
  });
  window.addEventListener('appinstalled', () => setState({ prompt: null, installed: true }));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function wasDismissedRecently(): boolean {
  try {
    const at = Number(localStorage.getItem(STORAGE_KEY));
    return at > 0 && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

function currentGuide(): InstallGuide | null {
  if (typeof navigator === 'undefined' || isStandalone()) return null;
  return detectInstallGuide(navigator.userAgent, navigator.maxTouchPoints);
}

export function useInstallPrompt() {
  const { prompt, installed } = useSyncExternalStore(
    subscribe,
    () => state,
    () => state
  );
  const [dismissed, setDismissed] = useState(wasDismissedRecently);
  const [guide] = useState(currentGuide);

  const install = useCallback(async () => {
    const event = state.prompt;
    if (!event) return;
    // prompt() só pode ser chamado uma vez por evento
    setState({ prompt: null });
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === 'accepted') setState({ installed: true });
  }, []);

  const dismiss = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEY, String(Date.now()));
    } catch {
      // sem storage (aba anônima): esconde só nesta sessão
    }
    setDismissed(true);
  }, []);

  let mode: InstallMode | null = null;
  if (!dismissed && !installed) {
    if (prompt) mode = 'prompt';
    else if (guide) mode = 'manual';
  }

  return { mode, guide, install, dismiss };
}

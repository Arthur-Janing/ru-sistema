import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { Dialog } from './Dialog';
import { ApiError } from '../lib/api';
import { isStandalone } from '../lib/install';
import { getPushState, isPushSupported, subscribeToPush } from '../lib/push';

// RF15 — na primeira vez que a pessoa abre o app instalado (pela tela
// inicial), convida a ativar os avisos no aparelho. O pedido nativo de
// permissão só pode sair de um toque (o iPhone recusa sem toque e o Chrome
// silencia sites que pedem sozinhos), então o app mostra este convite e o
// botão "Ativar avisos" é que abre a janela do sistema.
// Aparece uma vez só por aparelho: respondido (qualquer resposta), não volta.
// Quem disser "Agora não" ainda pode ativar depois pelo sino.

const STORAGE_KEY = 'ru_sistema_push_prompted';

function alreadyPrompted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    // sem storage não dá para lembrar a resposta: melhor não insistir
    return true;
  }
}

function markPrompted() {
  try {
    localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch {
    // aba anônima: some só nesta sessão
  }
}

export function PushPrompt() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // permissão já decidida (aceita ou bloqueada) não precisa de convite
    if (!isStandalone() || !isPushSupported() || alreadyPrompted()) return;
    if (Notification.permission !== 'default') return;

    let cancelled = false;
    getPushState()
      .then((state) => !cancelled && state === 'unsubscribed' && setOpen(true))
      .catch(() => {}); // backend fora do ar: tenta de novo na próxima abertura
    return () => {
      cancelled = true;
    };
  }, []);

  function close() {
    markPrompted();
    setOpen(false);
  }

  async function activate() {
    setBusy(true);
    setError(null);
    try {
      await subscribeToPush();
      // aceitou, bloqueou ou fechou a janela do sistema: o navegador já
      // registrou a escolha, então o convite cumpriu o papel
      close();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível ativar os avisos agora.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      title="Receber os avisos do RU?"
      onClose={close}
      actions={
        <>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            Agora não
          </button>
          <button type="button" className="btn btn-primary" onClick={activate} disabled={busy}>
            <BellRing size={16} aria-hidden="true" /> {busy ? 'Ativando…' : 'Ativar avisos'}
          </button>
        </>
      }
    >
      <p>
        Mudanças no cardápio, horários e avisos importantes do RU aparecem na tela do celular, mesmo
        com o app fechado.
      </p>
      <p className="small muted">
        Depois de tocar em Ativar, confirme em <strong>Permitir</strong>. Dá para desativar quando
        quiser pelo sino, no topo da tela.
      </p>
      {error && <p className="error-text">{error}</p>}
    </Dialog>
  );
}

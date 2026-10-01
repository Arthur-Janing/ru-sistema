import { useEffect, useId, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, X } from 'lucide-react';
import { ApiError } from '../lib/api';
import {
  getPushState,
  isIosBrowserTab,
  subscribeToPush,
  unsubscribeFromPush,
  type PushState,
} from '../lib/push';
import type { AppNotification, NotificationAction } from '../types';

interface NotificationCenterProps {
  notifications: AppNotification[];
  unreadIds: string[];
  onOpen: () => void;
  onNavigate: (tab: NotificationAction) => void;
}

const ACTION_LABELS: Record<NotificationAction, string> = {
  cardapio: 'Ver cardápio',
  avaliar: 'Avaliar refeição',
};

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// RF15 Notificações — sino no cabeçalho com o número de avisos não lidos e
// painel com os avisos enviados pelo admin. No fim do painel, a opção de
// receber os próximos avisos também como notificação no aparelho (push).
export function NotificationCenter({
  notifications,
  unreadIds,
  onOpen,
  onNavigate,
}: NotificationCenterProps) {
  const [open, setOpen] = useState(false);
  // não lidos no momento em que o painel abriu: continuam destacados enquanto
  // ele estiver aberto, mesmo já marcados como lidos
  const [highlighted, setHighlighted] = useState<string[]>([]);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const unreadCount = unreadIds.length;

  useEffect(() => {
    if (!open) return;

    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    function handleClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }

    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClick);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClick);
    };
  }, [open]);

  function toggle() {
    if (!open) {
      setHighlighted(unreadIds);
      onOpen();
    }
    setOpen(!open);
  }

  const label =
    unreadCount > 0
      ? `Avisos: ${unreadCount} ${unreadCount === 1 ? 'não lido' : 'não lidos'}`
      : 'Avisos';

  return (
    <div className="notif" ref={rootRef}>
      <button
        type="button"
        className="notif__bell"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
      >
        {unreadCount > 0 ? <BellRing size={20} /> : <Bell size={20} />}
        {unreadCount > 0 && (
          <span className="notif__count" aria-hidden="true">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section id={panelId} className="notif__panel" aria-label="Avisos do RU">
          <header className="notif__head">
            <h2>Avisos do RU</h2>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              aria-label="Fechar avisos"
              onClick={() => setOpen(false)}
            >
              <X size={16} />
            </button>
          </header>

          {notifications.length === 0 ? (
            <div className="empty-state">
              <Bell size={28} />
              <p>Nenhum aviso no momento.</p>
            </div>
          ) : (
            <ul className="notif__list">
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className={[
                    'notif__item',
                    n.priority === 'importante' ? 'notif__item--important' : '',
                    highlighted.includes(n.id) ? 'notif__item--unread' : '',
                  ].join(' ')}
                >
                  <div className="row row--between" style={{ gap: 'var(--space-2)' }}>
                    <strong>{n.title}</strong>
                    {n.priority === 'importante' && (
                      <span className="badge badge-red">Importante</span>
                    )}
                  </div>
                  <p className="notif__body">{n.body}</p>
                  <div className="row row--between row--wrap" style={{ gap: 'var(--space-2)' }}>
                    <time className="muted" dateTime={n.createdAt} style={{ fontSize: '0.75rem' }}>
                      {formatWhen(n.createdAt)}
                      {highlighted.includes(n.id) && ' · novo'}
                    </time>
                    {n.action && (
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => {
                          setOpen(false);
                          onNavigate(n.action!);
                        }}
                      >
                        {ACTION_LABELS[n.action]}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <PushToggle />
        </section>
      )}
    </div>
  );
}

// Ativa/desativa push neste aparelho. Só aparece quando faz sentido: some se o
// backend não tem push configurado e explica o caso do iPhone sem o app
// instalado, em vez de mostrar um botão que não funciona.
function PushToggle() {
  const [state, setState] = useState<PushState | 'loading'>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPushState()
      .then((s) => !cancelled && setState(s))
      .catch(() => !cancelled && setState('unavailable'));
    return () => {
      cancelled = true;
    };
  }, []);

  async function run(action: () => Promise<PushState>) {
    setBusy(true);
    setError(null);
    try {
      setState(await action());
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível alterar as notificações agora.'
      );
    } finally {
      setBusy(false);
    }
  }

  if (state === 'loading' || state === 'unavailable') return null;

  return (
    <footer className="notif__push">
      {state === 'unsupported' &&
        (isIosBrowserTab() ? (
          <p className="muted">
            No iPhone, para receber avisos no aparelho, adicione o RU Sistema à Tela de Início
            (Compartilhar → Adicionar à Tela de Início) e abra por lá.
          </p>
        ) : (
          <p className="muted">Este navegador não recebe notificações no aparelho.</p>
        ))}

      {state === 'denied' && (
        <p className="muted">
          As notificações estão bloqueadas para este site. Libere nas configurações do navegador
          para receber os avisos no aparelho.
        </p>
      )}

      {state === 'unsubscribed' && (
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={busy}
          onClick={() => run(subscribeToPush)}
        >
          <BellRing size={16} /> {busy ? 'Ativando…' : 'Receber avisos neste aparelho'}
        </button>
      )}

      {state === 'subscribed' && (
        <div className="row row--between row--wrap" style={{ gap: 'var(--space-2)' }}>
          <span className="success-text">Avisos ativados neste aparelho.</span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => run(unsubscribeFromPush)}
          >
            <BellOff size={16} /> {busy ? 'Desativando…' : 'Desativar'}
          </button>
        </div>
      )}

      {error && <p className="error-text">{error}</p>}
    </footer>
  );
}

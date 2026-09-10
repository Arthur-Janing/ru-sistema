import { Bell, X } from 'lucide-react';

interface NotificationBannerProps {
  onView: () => void;
  onDismiss: () => void;
}

// RF15 Notificações — banner in-app fixo no topo, mostrado quando um
// cardápio novo é publicado (ver useMenuNotifications).
export function NotificationBanner({ onView, onDismiss }: NotificationBannerProps) {
  return (
    <div
      role="status"
      className="row row--between row--wrap"
      style={{
        gap: 'var(--space-3)',
        padding: '0.6rem var(--space-4)',
        background: 'var(--color-mustard)',
        color: 'var(--color-charcoal)',
        borderBottom: '1px solid var(--color-charcoal)',
      }}
    >
      <div className="row" style={{ gap: 'var(--space-2)' }}>
        <Bell size={18} />
        <span style={{ fontWeight: 600 }}>Novo cardápio publicado</span>
      </div>

      <div className="row" style={{ gap: 'var(--space-2)' }}>
        <button
          type="button"
          onClick={onView}
          className="btn btn-sm"
          style={{
            borderColor: 'var(--color-charcoal)',
            background: 'var(--color-charcoal)',
            color: 'var(--color-mustard)',
          }}
        >
          Ver cardápio
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dispensar aviso"
          className="btn btn-sm btn-ghost"
          style={{ borderColor: 'transparent', color: 'var(--color-charcoal)' }}
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
}

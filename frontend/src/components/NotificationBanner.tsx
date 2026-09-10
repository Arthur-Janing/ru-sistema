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
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        padding: '0.6rem 1rem',
        background: 'var(--color-mustard)',
        color: 'var(--color-charcoal)',
        borderBottom: '1px solid var(--color-charcoal)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Bell size={18} />
        <span style={{ fontWeight: 600 }}>Novo cardápio publicado</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <button
          type="button"
          onClick={onView}
          style={{
            border: '1px solid var(--color-charcoal)',
            background: 'var(--color-charcoal)',
            color: 'var(--color-mustard)',
            padding: '0.3rem 0.7rem',
            fontFamily: 'var(--font-display)',
            fontSize: '0.75rem',
            textTransform: 'uppercase',
            letterSpacing: '0.03em',
            cursor: 'pointer',
          }}
        >
          Ver cardápio
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dispensar aviso"
          style={{
            border: 'none',
            background: 'transparent',
            color: 'var(--color-charcoal)',
            cursor: 'pointer',
            display: 'flex',
          }}
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
}

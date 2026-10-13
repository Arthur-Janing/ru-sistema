import { Bell, X } from 'lucide-react';

interface NotificationBannerProps {
  onView: () => void;
  onDismiss: () => void;
}

// RF15 Notificações — banner in-app fixo no topo, mostrado quando um
// cardápio novo é publicado (ver useMenuNotifications).
export function NotificationBanner({ onView, onDismiss }: NotificationBannerProps) {
  return (
    <div role="status" className="banner">
      <div className="banner__text">
        <Bell size={18} aria-hidden="true" />
        <span>Novo cardápio publicado</span>
      </div>

      <div className="banner__actions">
        <button type="button" onClick={onView} className="btn btn-sm">
          Ver cardápio
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dispensar aviso"
          className="btn btn-sm btn-icon btn-ghost"
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
}

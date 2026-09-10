import { useState } from 'react';
import { NavBar } from './components/NavBar';
import { NotificationBanner } from './components/NotificationBanner';
import { CardapioPage } from './pages/Cardapio';
import { AvaliarPage } from './pages/Avaliar';
import { AdminPage } from './pages/Admin';
import { useMenuNotifications } from './hooks/useMenuNotifications';
import { useAuth } from './hooks/useAuth';

export type Tab = 'cardapio' | 'avaliar' | 'admin';

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

export default function App() {
  const [tab, setTab] = useState<Tab>('cardapio');
  const { hasNewMenu, dismiss } = useMenuNotifications();
  const { user } = useAuth();

  return (
    <div className="appshell">
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>

      <header className="appheader">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            RU
          </span>
          <div className="brand-text">
            <strong>RU Sistema</strong>
            <span>Restaurante Universitário · UFSC</span>
          </div>
        </div>

        {user && (
          <div className="header-user">
            <span className="avatar-chip" aria-hidden="true">
              {initials(user.name) || '?'}
            </span>
            <span className="visually-hidden">Sessão de</span>
            {user.name}
          </div>
        )}
      </header>

      {hasNewMenu && (
        <NotificationBanner
          onView={() => {
            setTab('cardapio');
            dismiss();
          }}
          onDismiss={dismiss}
        />
      )}

      <div className="app-body">
        <NavBar active={tab} onChange={setTab} />

        <main id="conteudo" className="appmain">
          {tab === 'cardapio' && <CardapioPage />}
          {tab === 'avaliar' && <AvaliarPage />}
          {tab === 'admin' && <AdminPage />}
        </main>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { NavBar } from './components/NavBar';
import { NotificationBanner } from './components/NotificationBanner';
import { Footer } from './components/Footer';
import { CardapioPage } from './pages/Cardapio';
import { AvaliarPage } from './pages/Avaliar';
import { AdminPage } from './pages/Admin';
import { ResetPassword } from './pages/Admin/ResetPassword';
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

// RF12 — o link de redefinição de senha do Supabase Auth abre o app com
// #access_token=...&type=recovery na URL (fluxo implícito, sem o frontend
// precisar falar com o Supabase). Detectado uma vez no carregamento.
function getRecoveryTokenFromHash(): string | null {
  const hash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const params = new URLSearchParams(hash);
  return params.get('type') === 'recovery' ? params.get('access_token') : null;
}

export default function App() {
  const [tab, setTab] = useState<Tab>('cardapio');
  const [recoveryToken, setRecoveryToken] = useState<string | null>(getRecoveryTokenFromHash);
  const { hasNewMenu, dismiss } = useMenuNotifications();
  const { user } = useAuth();

  if (recoveryToken) {
    return (
      <ResetPassword
        accessToken={recoveryToken}
        onDone={() => {
          // limpa o token da URL pra não sobreviver a um refresh da página
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          setRecoveryToken(null);
          setTab('admin');
        }}
      />
    );
  }

  return (
    <div className="appshell">
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>

      <div className="govbar">
        <strong>Universidade Federal de Santa Catarina</strong>
        <span>Pró-Reitoria de Permanência e Assuntos Estudantis</span>
      </div>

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
          <Footer />
        </main>
      </div>
    </div>
  );
}

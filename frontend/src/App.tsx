import { useState } from 'react';
import { NavBar } from './components/NavBar';
import { NotificationBanner } from './components/NotificationBanner';
import { InstallBanner } from './components/InstallBanner';
import { NotificationCenter } from './components/NotificationCenter';
import { PushPrompt } from './components/PushPrompt';
import { Footer } from './components/Footer';
import { CardapioPage } from './pages/Cardapio';
import { AvaliarPage } from './pages/Avaliar';
import { RecargaPage } from './pages/Recarga';
import { AdminPage } from './pages/Admin';
import { ResetLinkInvalid, ResetPassword } from './pages/Admin/ResetPassword';
import { useMenuNotifications } from './hooks/useMenuNotifications';
import { useNotifications } from './hooks/useNotifications';
import { useInstallPrompt } from './hooks/useInstallPrompt';
import { useAuth } from './hooks/useAuth';
import { initials } from './lib/text';

export type Tab = 'cardapio' | 'avaliar' | 'recarga' | 'admin';

function hashParams() {
  const hash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  return new URLSearchParams(hash);
}

// RF12 — o link de redefinição de senha do Supabase Auth abre o app com
// #access_token=...&type=recovery na URL (fluxo implícito, sem o frontend
// precisar falar com o Supabase). Detectado uma vez no carregamento.
function getRecoveryTokenFromHash(): string | null {
  const params = hashParams();
  return params.get('type') === 'recovery' ? params.get('access_token') : null;
}

// Link vencido ou já usado: o Supabase volta com #error_code=otp_expired
// (e error_description) no lugar do token — o único fluxo de e-mail do app é
// a redefinição de senha.
function hasRecoveryErrorInHash(): boolean {
  const params = hashParams();
  return params.has('error_code') || params.has('error');
}

// tira o token/erro da URL pra não sobreviver a um refresh da página
function clearHash() {
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

const TABS: Tab[] = ['cardapio', 'avaliar', 'recarga', 'admin'];

// RF15 — tocar numa notificação push abre o app em /?aba=cardapio (ver
// public/push-sw.js). Lido uma vez no carregamento e tirado da URL, para um
// refresh depois não voltar à mesma aba.
function getInitialTab(): Tab {
  const params = new URLSearchParams(window.location.search);
  const aba = params.get('aba');
  if (aba === null) return 'cardapio';

  params.delete('aba');
  const query = params.toString();
  window.history.replaceState(
    null,
    '',
    window.location.pathname + (query ? `?${query}` : '') + window.location.hash
  );
  return TABS.includes(aba as Tab) ? (aba as Tab) : 'cardapio';
}

export default function App() {
  const [tab, setTab] = useState<Tab>(getInitialTab);
  const [recoveryToken, setRecoveryToken] = useState<string | null>(getRecoveryTokenFromHash);
  const [recoveryLinkFailed, setRecoveryLinkFailed] = useState(hasRecoveryErrorInHash);
  const { hasNewMenu, dismiss } = useMenuNotifications();
  const { notifications, unreadIds, markAllRead } = useNotifications();
  const { user } = useAuth();
  const install = useInstallPrompt();

  if (recoveryToken) {
    return (
      <ResetPassword
        accessToken={recoveryToken}
        onDone={() => {
          clearHash();
          setRecoveryToken(null);
          setTab('admin');
        }}
      />
    );
  }

  if (recoveryLinkFailed) {
    return (
      <ResetLinkInvalid
        onDone={() => {
          clearHash();
          setRecoveryLinkFailed(false);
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
        <span>Campus Araranguá</span>
      </div>

      <header className="appheader">
        <button
          type="button"
          className="brand"
          onClick={() => setTab('cardapio')}
          aria-label="RU Sistema — ir para o cardápio"
        >
          <span className="brand-mark" aria-hidden="true">
            RU
          </span>
          <span className="brand-text" aria-hidden="true">
            <strong>RU Sistema</strong>
            <span>UFSC · Campus Araranguá</span>
          </span>
        </button>

        <div className="header-actions">
          {user && (
            <div className="header-user">
              <span className="avatar-chip" aria-hidden="true">
                {initials(user.name) || '?'}
              </span>
              <span className="visually-hidden">Sessão de</span>
              <span className="header-user__name">{user.name}</span>
            </div>
          )}

          <NotificationCenter
            notifications={notifications}
            unreadIds={unreadIds}
            onOpen={markAllRead}
            onNavigate={setTab}
          />
        </div>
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

      {/* um banner por vez: o aviso de cardápio novo tem prioridade */}
      {!hasNewMenu && install.mode && (
        <InstallBanner
          mode={install.mode}
          guide={install.guide}
          onInstall={install.install}
          onDismiss={install.dismiss}
        />
      )}

      <div className="app-body">
        <NavBar active={tab} onChange={setTab} />

        <main id="conteudo" className="appmain">
          {tab === 'cardapio' && <CardapioPage />}
          {tab === 'avaliar' && <AvaliarPage />}
          {tab === 'recarga' && <RecargaPage onNavigate={setTab} />}
          {tab === 'admin' && <AdminPage />}
        </main>
      </div>

      <Footer />

      {/* RF15 — convite para ativar os avisos na 1ª abertura do app instalado */}
      <PushPrompt />
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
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
import { isMealLink, type MealLink } from './lib/evaluation';

export type Tab = 'cardapio' | 'avaliar' | 'recarga' | 'admin';

function hashParams() {
  const hash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  return new URLSearchParams(hash);
}

// RF12 — os links dos e-mails do Supabase Auth abrem o app com
// #access_token=...&type=recovery (redefinição de senha) ou type=invite
// (convite para o painel) na URL — fluxo implícito, sem o frontend precisar
// falar com o Supabase. Nos dois casos a pessoa define a senha. Detectado uma
// vez no carregamento.
interface PasswordLink {
  token: string;
  mode: 'recovery' | 'invite';
}

function getPasswordLinkFromHash(): PasswordLink | null {
  const params = hashParams();
  const type = params.get('type');
  const token = params.get('access_token');
  if (!token || (type !== 'recovery' && type !== 'invite')) return null;
  return { token, mode: type };
}

// Link vencido ou já usado: o Supabase volta com #error_code=otp_expired
// (e error_description) no lugar do token — os únicos fluxos de e-mail do
// app são a redefinição de senha e o convite.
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

// RF05 — o cartaz com QR code do RU abre /?aba=avaliar&refeicao=agora (ou
// cafe/almoco/jantar): o Avaliar já vem com a refeição marcada. Lido uma vez
// e tirado da URL, como a aba.
function getInitialMealLink(): MealLink | null {
  const params = new URLSearchParams(window.location.search);
  const refeicao = params.get('refeicao');
  if (refeicao === null) return null;

  params.delete('refeicao');
  const query = params.toString();
  window.history.replaceState(
    null,
    '',
    window.location.pathname + (query ? `?${query}` : '') + window.location.hash
  );
  return isMealLink(refeicao) ? refeicao : null;
}

export default function App() {
  // antes de getInitialTab: as duas tiram o próprio parâmetro da URL
  const [initialMeal] = useState<MealLink | null>(getInitialMealLink);
  const [tab, setTab] = useState<Tab>(getInitialTab);
  const [passwordLink, setPasswordLink] = useState<PasswordLink | null>(getPasswordLinkFromHash);
  const [recoveryLinkFailed, setRecoveryLinkFailed] = useState(hasRecoveryErrorInHash);
  const { hasNewMenu, dismiss } = useMenuNotifications();
  const { notifications, unreadIds, markAllRead } = useNotifications();
  const { user } = useAuth();
  const install = useInstallPrompt();

  // RNF Usabilidade — trocar de tela começa do topo: sem isso, quem rolou o
  // cardápio até o fim e toca em "Avaliar" cai no meio do formulário. Só na
  // troca, não na abertura (o navegador restaura a rolagem num refresh).
  const shownTab = useRef(tab);
  useEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    window.scrollTo(0, 0);
  }, [tab]);

  if (passwordLink) {
    return (
      <ResetPassword
        accessToken={passwordLink.token}
        mode={passwordLink.mode}
        onDone={() => {
          clearHash();
          setPasswordLink(null);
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
          {tab === 'avaliar' && <AvaliarPage initialMeal={initialMeal} />}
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

import { useState } from 'react';
import {
  LayoutDashboard,
  LogOut,
  ShieldAlert,
  UtensilsCrossed,
  Users,
  History,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { AdminLogin } from './AdminLogin';
import { AdminMenuManager } from './AdminMenuManager';
import { AdminDashboard } from './AdminDashboard';
import { AdminReviewsHistory } from './AdminReviewsHistory';
import { AdminUsers } from './AdminUsers';

type AdminTab = 'dashboard' | 'cardapio' | 'historico' | 'usuarios';

const TABS: { id: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'cardapio', label: 'Cardápio', icon: UtensilsCrossed },
  { id: 'historico', label: 'Histórico', icon: History },
  { id: 'usuarios', label: 'Usuários', icon: Users },
];

// RF12 Gerenciamento de Usuários (gate por papel) + RF01/02/09/10/11/13/16.
// A checagem de papel aqui é só conveniência de UI — toda rota sensível
// (POST/DELETE /menu, GET /reviews*) já exige admin no backend (requireAdmin).
export function AdminPage() {
  const { user, loading, logout } = useAuth();
  const [tab, setTab] = useState<AdminTab>('dashboard');

  if (loading) {
    return (
      <div className="page">
        <div className="skeleton" style={{ height: 120 }} />
      </div>
    );
  }

  if (!user) {
    return <AdminLogin />;
  }

  if (user.role !== 'admin') {
    return (
      <div className="page">
        <p className="notice notice--error">
          <ShieldAlert size={18} />
          Sua conta ({user.name}) não tem acesso ao painel administrativo.
        </p>
        <button className="btn" onClick={logout}>
          <LogOut size={16} /> Sair
        </button>
      </div>
    );
  }

  return (
    <div className="page page--wide">
      <header className="page-head row row--between row--wrap">
        <div>
          <h1>Painel administrativo</h1>
          <p className="muted">Olá, {user.name}</p>
        </div>
        <button className="btn" onClick={logout}>
          <LogOut size={16} /> Sair
        </button>
      </header>

      <div
        className="row"
        style={{ gap: 0, borderBottom: '1px solid var(--color-steel)', overflowX: 'auto' }}
      >
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className="btn"
            style={{
              flex: 'none',
              border: 'none',
              borderBottom:
                tab === id ? '2px solid var(--color-ufsc-blue)' : '2px solid transparent',
              borderRadius: 0,
              background: 'transparent',
              color: tab === id ? 'var(--color-ufsc-blue)' : '#5c5e52',
            }}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>

      {tab === 'dashboard' && <AdminDashboard />}
      {tab === 'cardapio' && <AdminMenuManager />}
      {tab === 'historico' && <AdminReviewsHistory />}
      {tab === 'usuarios' && <AdminUsers />}
    </div>
  );
}

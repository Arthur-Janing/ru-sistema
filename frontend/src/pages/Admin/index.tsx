import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { AdminLogin } from './AdminLogin';
import { AdminMenuManager } from './AdminMenuManager';
import { AdminDashboard } from './AdminDashboard';
import { AdminReviewsHistory } from './AdminReviewsHistory';
import { AdminUsers } from './AdminUsers';

type AdminTab = 'dashboard' | 'cardapio' | 'historico' | 'usuarios';

// RF12 Gerenciamento de Usuários (gate por papel) + RF01/02/09/10/11/13/16.
// A checagem de papel aqui é só conveniência de UI — toda rota sensível
// (POST/DELETE /menu, GET /reviews*) já exige admin no backend (requireAdmin).
export function AdminPage() {
  const { user, loading, logout } = useAuth();
  const [tab, setTab] = useState<AdminTab>('dashboard');

  if (loading) {
    return (
      <p className="muted" style={{ padding: '1rem' }}>
        Carregando…
      </p>
    );
  }

  if (!user) {
    return <AdminLogin />;
  }

  if (user.role !== 'admin') {
    return (
      <div style={{ padding: '1rem' }}>
        <p className="panel">Sua conta ({user.name}) não tem acesso ao painel administrativo.</p>
        <button className="btn" style={{ marginTop: '0.75rem' }} onClick={logout}>
          <LogOut size={16} /> Sair
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1rem' }}>
      <header
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
      >
        <div>
          <h1 style={{ fontSize: '1.4rem' }}>Painel administrativo</h1>
          <p className="muted">Olá, {user.name}</p>
        </div>
        <button className="btn" onClick={logout}>
          <LogOut size={16} /> Sair
        </button>
      </header>

      <div style={{ display: 'flex', gap: '0.5rem', borderBottom: '1px solid var(--color-steel)' }}>
        {(
          [
            { id: 'dashboard', label: 'Dashboard' },
            { id: 'cardapio', label: 'Cardápio' },
            { id: 'historico', label: 'Histórico' },
            { id: 'usuarios', label: 'Usuários' },
          ] as { id: AdminTab; label: string }[]
        ).map(({ id, label }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className="btn"
            style={{
              border: 'none',
              borderBottom: tab === id ? '2px solid var(--color-mustard)' : '2px solid transparent',
              borderRadius: 0,
              background: 'transparent',
              color: 'var(--color-charcoal)',
            }}
          >
            {label}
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

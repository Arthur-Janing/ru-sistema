import { useState } from 'react';
import { NavBar } from './components/NavBar';
import { CardapioPage } from './pages/Cardapio';
import { AvaliarPage } from './pages/Avaliar';
import { AdminPage } from './pages/Admin';

export type Tab = 'cardapio' | 'avaliar' | 'admin';

export default function App() {
  const [tab, setTab] = useState<Tab>('cardapio');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <header
        style={{
          background: 'var(--color-charcoal)',
          color: 'var(--color-paper)',
          padding: '0.9rem 1rem',
          borderBottom: '3px solid var(--color-mustard)',
        }}
      >
        <h1 style={{ fontSize: '1.1rem', color: 'var(--color-paper)' }}>RU Sistema</h1>
      </header>

      <main style={{ flex: 1, maxWidth: 720, width: '100%', margin: '0 auto' }}>
        {tab === 'cardapio' && <CardapioPage />}
        {tab === 'avaliar' && <AvaliarPage />}
        {tab === 'admin' && <AdminPage />}
      </main>

      <NavBar active={tab} onChange={setTab} />
    </div>
  );
}

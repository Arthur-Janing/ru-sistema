import { ClipboardList, Star, ShieldCheck } from 'lucide-react';
import type { Tab } from '../App';

interface NavBarProps {
  active: Tab;
  onChange: (tab: Tab) => void;
}

const ITEMS: { id: Tab; label: string; icon: typeof ClipboardList }[] = [
  { id: 'cardapio', label: 'Cardápio', icon: ClipboardList },
  { id: 'avaliar', label: 'Avaliar', icon: Star },
  { id: 'admin', label: 'Admin', icon: ShieldCheck },
];

// Navegação mobile-first (RNF Responsividade) — barra fixa no rodapé em
// telas estreitas, funciona igualmente como barra superior em telas largas.
export function NavBar({ active, onChange }: NavBarProps) {
  return (
    <nav
      style={{
        display: 'flex',
        borderTop: '1px solid var(--color-steel)',
        background: 'var(--color-panel)',
      }}
    >
      {ITEMS.map(({ id, label, icon: Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            onClick={() => onChange(id)}
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.6rem 0.25rem',
              background: isActive ? 'var(--color-charcoal)' : 'transparent',
              color: isActive ? 'var(--color-mustard)' : 'var(--color-ink)',
              border: 'none',
              borderRight: '1px solid var(--color-steel)',
              cursor: 'pointer',
              fontFamily: 'var(--font-display)',
              fontSize: '0.7rem',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            <Icon size={20} strokeWidth={1.75} />
            {label}
          </button>
        );
      })}
    </nav>
  );
}

import { ClipboardList, Star, ShieldCheck } from 'lucide-react';
import type { Tab } from '../App';

interface NavBarProps {
  active: Tab;
  onChange: (tab: Tab) => void;
}

const ITEMS: { id: Tab; label: string; icon: typeof ClipboardList }[] = [
  { id: 'cardapio', label: 'Cardápio', icon: ClipboardList },
  { id: 'avaliar', label: 'Avaliar / Denunciar', icon: Star },
  { id: 'admin', label: 'Admin', icon: ShieldCheck },
];

// Navegação mobile-first (RNF Responsividade): o mesmo <nav> vira barra fixa
// no rodapé em telas estreitas e rail lateral fixo em telas largas — a troca
// de layout é só CSS (ver .navrail em index.css), sem duplicar markup.
export function NavBar({ active, onChange }: NavBarProps) {
  return (
    <nav className="navrail" aria-label="Navegação principal">
      {ITEMS.map(({ id, label, icon: Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            className="navrail__item"
            onClick={() => onChange(id)}
            aria-current={isActive ? 'page' : undefined}
          >
            <Icon size={20} strokeWidth={1.75} />
            {label}
          </button>
        );
      })}
    </nav>
  );
}

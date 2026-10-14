import { ClipboardList, CreditCard, Star, ShieldCheck } from 'lucide-react';
import type { Tab } from '../App';

interface NavBarProps {
  active: Tab;
  onChange: (tab: Tab) => void;
}

const ITEMS: { id: Tab; label: string; hint: string; icon: typeof ClipboardList }[] = [
  {
    id: 'cardapio',
    label: 'Cardápio',
    hint: 'O que será servido na semana',
    icon: ClipboardList,
  },
  {
    id: 'avaliar',
    label: 'Avaliar / Denunciar',
    hint: 'Anônimo, em menos de um minuto',
    icon: Star,
  },
  {
    id: 'recarga',
    label: 'Recarga',
    hint: 'Créditos do cartão, no app.ufsc.br',
    icon: CreditCard,
  },
  { id: 'admin', label: 'Admin', hint: 'Painel da gestão do RU', icon: ShieldCheck },
];

// Navegação mobile-first (RNF Responsividade): o mesmo <nav> vira barra fixa
// no rodapé em telas estreitas e rail lateral fixo em telas largas — a troca
// de layout é só CSS (ver .navrail em index.css), sem duplicar markup. As
// dicas por item e o rodapé do rail só aparecem no desktop e ficam fora do
// nome acessível do botão (aria-hidden).
export function NavBar({ active, onChange }: NavBarProps) {
  return (
    <nav className="navrail" aria-label="Navegação principal">
      <span className="eyebrow navrail__eyebrow" aria-hidden="true">
        Navegação
      </span>
      {ITEMS.map(({ id, label, hint, icon: Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            type="button"
            className="navrail__item"
            onClick={() => onChange(id)}
            aria-current={isActive ? 'page' : undefined}
          >
            <span className="navrail__icon" aria-hidden="true">
              <Icon size={20} strokeWidth={1.75} />
            </span>
            <span className="navrail__text">
              {label}
              <span className="navrail__hint" aria-hidden="true">
                {hint}
              </span>
            </span>
          </button>
        );
      })}
      <div className="navrail__foot" aria-hidden="true">
        <strong>RU Araranguá</strong>
        <span>Aberto todos os dias, inclusive fins de semana e feriados.</span>
      </div>
    </nav>
  );
}

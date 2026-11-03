import { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
import type { MuralItem } from '../../types';

const VISIBLE = 3;

// RF08/RF16 — "Você falou, nós fizemos": denúncias resolvidas cuja resposta
// o painel publicou. Só a categoria e a resposta; o texto da denúncia nunca
// aparece. Sem nada publicado (ou se a consulta falhar), não ocupa espaço.
export function ImprovementsWall() {
  const [items, setItems] = useState<MuralItem[] | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<MuralItem[]>('/evaluations/improvements', { auth: false })
      .then((list) => !cancelled && setItems(list))
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!items || items.length === 0) return null;
  const shown = expanded ? items : items.slice(0, VISIBLE);

  return (
    <section className="panel stack" aria-labelledby="mural-titulo">
      <div className="panel-head">
        <h2 id="mural-titulo">
          <Megaphone size={18} aria-hidden="true" /> Você falou, nós fizemos
        </h2>
      </div>
      <ul className="list-plain mural">
        {shown.map((item, i) => (
          <li key={i} className="stack--tight">
            {item.category && <span className="badge">{item.category}</span>}
            <p>{item.response}</p>
            {item.resolvedOn && (
              <span className="muted text-xs">Resolvido em {formatDatePtBr(item.resolvedOn)}</span>
            )}
          </li>
        ))}
      </ul>
      {items.length > VISIBLE && (
        <button type="button" className="link-button" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Ver menos' : `Ver todas (${items.length})`}
        </button>
      )}
    </section>
  );
}

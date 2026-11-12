import { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
import type { MuralItem } from '../../types';

const VISIBLE = 3;

// RF08/RF16 — "Você falou, nós fizemos": denúncias resolvidas cuja resposta
// o painel publicou. A categoria, o resumo público do que foi relatado
// (escrito pelo painel) e a resposta; o texto original da denúncia nunca
// aparece. Sem nada publicado (ou se a consulta falhar), não ocupa espaço —
// a não ser com showEmpty (aba "Respostas públicas"), que mostra o estado
// vazio para a aba não ficar em branco.
export function ImprovementsWall({ showEmpty = false }: { showEmpty?: boolean } = {}) {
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

  if (!items) {
    return showEmpty ? <div className="skeleton" style={{ height: 160 }} aria-busy="true" /> : null;
  }
  if (items.length === 0 && !showEmpty) return null;
  const shown = expanded ? items : items.slice(0, VISIBLE);

  return (
    <section className="panel stack" aria-labelledby="mural-titulo">
      <div className="panel-head">
        <h2 id="mural-titulo">
          <Megaphone size={18} aria-hidden="true" /> Você falou, nós fizemos
        </h2>
      </div>
      {items.length === 0 ? (
        <p className="muted">
          Ainda não há respostas publicadas. Quando uma denúncia for resolvida e a equipe publicar a
          resposta, ela aparece aqui.
        </p>
      ) : (
        <ul className="list-plain mural">
          {shown.map((item, i) => (
            <li key={i} className="stack--tight">
              {item.category && <span className="badge">{item.category}</span>}
              {item.summary ? (
                <>
                  <div className="mural__said">
                    <span className="mural__label">O que foi relatado</span>
                    <p>{item.summary}</p>
                  </div>
                  <div className="mural__done">
                    <span className="mural__label">O que fizemos</span>
                    <p>{item.response}</p>
                  </div>
                </>
              ) : (
                <p>{item.response}</p>
              )}
              {item.resolvedOn && (
                <span className="muted text-xs">
                  Resolvido em {formatDatePtBr(item.resolvedOn)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {items.length > VISIBLE && (
        <button type="button" className="link-button" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Ver menos' : `Ver todas (${items.length})`}
        </button>
      )}
    </section>
  );
}

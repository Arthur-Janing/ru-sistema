import { useEffect, useState, type RefObject } from 'react';

export interface ScrollEdges {
  // ainda há conteúdo escondido antes (à esquerda) / depois (à direita)
  start: boolean;
  end: boolean;
}

// RNF Usabilidade — numa faixa que rola na horizontal (abas do painel no
// celular), diz de que lado ainda há itens fora da tela, para o CSS esmaecer
// essa borda: sem a pista, quem vê quatro abas cheias não imagina as outras.
// `watch` refaz a conta quando o conteúdo muda (ex.: quantidade de abas).
export function useScrollEdges(ref: RefObject<HTMLElement | null>, watch?: unknown): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>({ start: false, end: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    function update() {
      if (!el) return;
      // 1px de folga: scrollLeft pode vir fracionado em telas com zoom
      const start = el.scrollLeft > 1;
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    }

    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [ref, watch]);

  return edges;
}

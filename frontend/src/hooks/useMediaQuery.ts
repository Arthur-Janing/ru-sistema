import { useSyncExternalStore } from 'react';

// Acompanha uma media query (ex.: '(max-width: 719px)') para os poucos casos
// em que o celular pede outra marcação, não só outro CSS — como a semana do
// cardápio, que vira lista em vez de tabela. Onde não há matchMedia (testes,
// navegador muito antigo) vale `false`, isto é, o layout de desktop.
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia?.(query);
      if (!list) return () => {};
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false
  );
}

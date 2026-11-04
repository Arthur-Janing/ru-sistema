import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Dish } from '../types';

/**
 * RF01/RF02 — catálogo de pratos (GET /dishes) para as listas de escolha do
 * cardápio. Se a API falhar, a lista fica vazia e os campos continuam
 * aceitando texto digitado — o cardápio nunca deixa de poder ser salvo por
 * causa do catálogo. `reload` depois de salvar: o backend cadastra os pratos
 * novos que foram digitados.
 */
export function useDishes() {
  const [dishes, setDishes] = useState<Dish[]>([]);

  const reload = useCallback(async () => {
    try {
      const data = await api.get<Dish[]>('/dishes');
      setDishes(Array.isArray(data) ? data : []);
    } catch {
      // sem catálogo: campos de texto livre
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Dish[]>('/dishes')
      .then((data) => {
        if (!cancelled) setDishes(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        // sem catálogo: campos de texto livre
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { dishes, setDishes, reload };
}

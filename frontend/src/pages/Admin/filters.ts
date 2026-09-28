import { todayISO } from '../../lib/dates';
import { addDays } from '../../lib/evaluation';
import type { EvaluationFilters } from '../../types';

// Filtros do painel de avaliações (Dashboard e Histórico): padrão dos
// últimos 30 dias e a query string para a API.

export function defaultFilters(): EvaluationFilters {
  const to = todayISO();
  return { from: addDays(to, -29), to };
}

// Query string dos filtros para GET /evaluations, /report e /export.
export function filtersQuery(filters: EvaluationFilters) {
  const params = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.meal) params.set('meal', filters.meal);
  if (filters.questionId) params.set('questionId', filters.questionId);
  if (filters.reasonId) params.set('reasonId', filters.reasonId);
  if (filters.commentKind) params.set('commentKind', filters.commentKind);
  return params.toString();
}

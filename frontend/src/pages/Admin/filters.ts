import { daysBetween, todayISO } from '../../lib/dates';
import { addDays } from '../../lib/evaluation';
import type { EvaluationFilters } from '../../types';

// Período imediatamente anterior, com o mesmo número de dias: 01/09 a 30/09
// compara com 02/08 a 31/08 (RF09/RF10 — "este mês contra o anterior").
export function previousPeriod(filters: EvaluationFilters): EvaluationFilters {
  const length = daysBetween(filters.from, filters.to) + 1;
  const to = addDays(filters.from, -1);
  return { ...filters, from: addDays(to, -(length - 1)), to };
}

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
  if (filters.commentKind === 'denuncia' && filters.treatmentStatus) {
    params.set('treatmentStatus', filters.treatmentStatus);
  }
  return params.toString();
}

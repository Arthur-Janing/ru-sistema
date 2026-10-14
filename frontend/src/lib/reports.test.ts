import { describe, expect, it } from 'vitest';
import type { EvaluationRow, ReportTreatment } from '../types';
import {
  agingBuckets,
  categoryBreakdown,
  compareReports,
  computeReportKpis,
  DEFAULT_REPORT_FILTERS,
  formatHours,
  hasActiveFilters,
  matchesReportFilters,
  reportProtocol,
  slaInfo,
} from './reports';

// RF08 — regras do CRM de denúncias: prazo de 7 dias, fila de trabalho,
// filtros e indicadores.

const NOW = new Date('2026-10-14T12:00:00Z');

function treatment(overrides: Partial<ReportTreatment> = {}): ReportTreatment {
  return {
    status: 'recebida',
    note: null,
    updatedAt: null,
    updatedByName: null,
    number: 1,
    priority: 'media',
    category: null,
    assignee: null,
    firstActionAt: null,
    resolvedAt: null,
    ...overrides,
  };
}

function report(
  id: string,
  createdAt: string,
  t: Partial<ReportTreatment> = {},
  overrides: Partial<EvaluationRow> = {}
): EvaluationRow {
  return {
    id,
    meal_date: createdAt.slice(0, 10),
    meal: 'almoco',
    comment: 'Cabelo na comida',
    comment_kind: 'denuncia',
    created_at: createdAt,
    treatment: treatment(t),
    attachments: [],
    evaluation_answers: [],
    ...overrides,
  };
}

describe('reportProtocol', () => {
  it('formata o número com 4 dígitos e cai para o id sem número', () => {
    expect(reportProtocol(report('a', '2026-10-01T12:00:00Z', { number: 42 }))).toBe('DEN-0042');
    expect(reportProtocol(report('abcdef123', '2026-10-01T12:00:00Z', { number: null }))).toBe(
      'DEN-abcdef'
    );
  });
});

describe('slaInfo', () => {
  it('aberta: no prazo, vence logo e atrasada', () => {
    expect(slaInfo(report('a', '2026-10-13T12:00:00Z'), NOW)).toMatchObject({
      state: 'no_prazo',
      label: '6 dias de prazo',
    });
    expect(slaInfo(report('a', '2026-10-09T12:00:00Z'), NOW)).toMatchObject({
      state: 'vence_logo',
      tone: 'warn',
      label: 'Vence em 2 dias',
    });
    expect(slaInfo(report('a', '2026-10-07T13:00:00Z'), NOW).label).toBe('Vence hoje');
    expect(slaInfo(report('a', '2026-10-04T12:00:00Z'), NOW)).toMatchObject({
      state: 'atrasada',
      tone: 'bad',
      label: 'Atrasada há 3 dias',
    });
  });

  it('resolvida: dentro ou fora do prazo, pela data em que foi resolvida', () => {
    expect(
      slaInfo(
        report('a', '2026-10-01T12:00:00Z', {
          status: 'resolvida',
          resolvedAt: '2026-10-03T12:00:00Z',
          // anotação posterior não conta
          updatedAt: '2026-10-13T12:00:00Z',
        }),
        NOW
      )
    ).toMatchObject({ state: 'resolvida_no_prazo', label: 'Resolvida em 2 dias' });
    expect(
      slaInfo(
        report('a', '2026-10-01T12:00:00Z', {
          status: 'resolvida',
          resolvedAt: '2026-10-10T12:00:00Z',
        }),
        NOW
      )
    ).toMatchObject({ state: 'resolvida_fora', tone: 'warn' });
  });
});

describe('compareReports', () => {
  it('abertas antes; mais graves antes; entre iguais, a mais antiga primeiro', () => {
    const rows = [
      report('resolvida', '2026-10-01T12:00:00Z', {
        status: 'resolvida',
        resolvedAt: '2026-10-02T12:00:00Z',
      }),
      report('media-nova', '2026-10-12T12:00:00Z'),
      report('media-antiga', '2026-10-05T12:00:00Z'),
      report('urgente', '2026-10-13T12:00:00Z', { priority: 'urgente' }),
    ];
    expect(rows.sort(compareReports).map((r) => r.id)).toEqual([
      'urgente',
      'media-antiga',
      'media-nova',
      'resolvida',
    ]);
  });
});

describe('matchesReportFilters', () => {
  const ana = { id: 'admin-ana', name: 'Ana' };
  const rows = [
    report('a', '2026-10-01T12:00:00Z', {
      number: 42,
      priority: 'alta',
      category: 'higiene',
      assignee: ana,
    }),
    report('b', '2026-10-12T12:00:00Z', { number: 7 }, { comment: 'Feijão azedo', meal: 'jantar' }),
  ];
  const ids = (filters: Partial<typeof DEFAULT_REPORT_FILTERS>, me: string | null = null) =>
    rows
      .filter((r) => matchesReportFilters(r, { ...DEFAULT_REPORT_FILTERS, ...filters }, me, NOW))
      .map((r) => r.id);

  it('sem filtros, tudo passa', () => {
    expect(ids({})).toEqual(['a', 'b']);
    expect(hasActiveFilters(DEFAULT_REPORT_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...DEFAULT_REPORT_FILTERS, search: 'x' })).toBe(true);
  });

  it('busca por protocolo (com ou sem prefixo), texto sem acento e responsável', () => {
    expect(ids({ search: '42' })).toEqual(['a']);
    expect(ids({ search: 'den-0042' })).toEqual(['a']);
    expect(ids({ search: 'feijao' })).toEqual(['b']);
    expect(ids({ search: 'ana' })).toEqual(['a']);
  });

  it('prioridade, categoria, responsável, refeição e atrasadas', () => {
    expect(ids({ priority: 'alta' })).toEqual(['a']);
    expect(ids({ category: 'higiene' })).toEqual(['a']);
    expect(ids({ category: 'sem' })).toEqual(['b']);
    expect(ids({ assignee: 'meus' }, 'admin-ana')).toEqual(['a']);
    expect(ids({ assignee: 'meus' }, null)).toEqual([]);
    expect(ids({ assignee: 'sem' })).toEqual(['b']);
    expect(ids({ assignee: 'admin-ana' })).toEqual(['a']);
    expect(ids({ meal: 'jantar' })).toEqual(['b']);
    expect(ids({ onlyOverdue: true })).toEqual(['a']);
  });
});

describe('indicadores', () => {
  const rows = [
    // nova, sem nenhuma ação, urgente, atrasada
    report('a', '2026-10-01T12:00:00Z', { priority: 'urgente' }),
    // em apuração com responsável, 1ª ação 6 h depois
    report('b', '2026-10-12T12:00:00Z', {
      status: 'em_apuracao',
      assignee: { id: 'x', name: 'Ana' },
      firstActionAt: '2026-10-12T18:00:00Z',
      updatedAt: '2026-10-12T18:00:00Z',
      category: 'higiene',
    }),
    // resolvida em 2 dias, 1ª ação 2 h depois
    report('c', '2026-10-01T12:00:00Z', {
      status: 'resolvida',
      firstActionAt: '2026-10-01T14:00:00Z',
      resolvedAt: '2026-10-03T12:00:00Z',
      category: 'higiene',
    }),
    // resolvida em 9 dias (fora do prazo)
    report('d', '2026-10-01T12:00:00Z', {
      status: 'resolvida',
      resolvedAt: '2026-10-10T12:00:00Z',
      category: 'atendimento',
    }),
  ];

  it('computeReportKpis', () => {
    expect(computeReportKpis(rows, NOW)).toEqual({
      total: 4,
      open: 2,
      untouched: 1,
      inProgress: 1,
      overdue: 1,
      critical: 1,
      unassigned: 1,
      resolved: 2,
      resolvedOnTime: 1,
      avgResolutionDays: 5.5,
      avgFirstResponseHours: 4,
    });
  });

  it('agingBuckets conta só as abertas', () => {
    expect(agingBuckets(rows, NOW).map((b) => b.count)).toEqual([1, 0, 1]);
  });

  it('categoryBreakdown: mais frequente primeiro, sem categoria por último no empate', () => {
    expect(categoryBreakdown(rows)).toEqual([
      { category: 'higiene', total: 2, open: 1 },
      { category: 'atendimento', total: 1, open: 0 },
      { category: null, total: 1, open: 1 },
    ]);
  });

  it('formatHours', () => {
    expect(formatHours(null)).toBe('—');
    expect(formatHours(0.5)).toBe('menos de 1 h');
    expect(formatHours(6)).toBe('6 h');
    expect(formatHours(60)).toBe('2,5 dias');
  });
});

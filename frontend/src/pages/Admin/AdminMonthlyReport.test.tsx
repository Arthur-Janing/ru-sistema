// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastClosedMonth, monthLabel, monthRange, shiftMonth } from '../../lib/monthly';
import type { EvaluationReport } from '../../types';
import { AdminMonthlyReport } from './AdminMonthlyReport';

// RF10 — relatório mensal para a CIAE.

const get = vi.fn();
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args) },
}));

describe('meses do relatório', () => {
  it('primeiro e último dia, inclusive fevereiro e virada de ano', () => {
    expect(monthRange('2026-10')).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });

  it('o mês fechado mais recente e o rótulo', () => {
    expect(lastClosedMonth('2026-11-01')).toBe('2026-10');
    expect(lastClosedMonth('2027-01-15')).toBe('2026-12');
    expect(monthLabel('2026-10')).toBe('outubro de 2026');
  });
});

function report(overrides: Partial<EvaluationReport> = {}): EvaluationReport {
  return {
    filters: { from: '2026-10-01', to: '2026-10-31' },
    totalEvaluations: 120,
    withComment: 30,
    reports: 4,
    reportsOpen: 1,
    questions: [
      {
        id: 'q-comida',
        code: 'comida',
        dimension: 'Comida',
        prompt: 'Como estava a comida?',
        answerTypeName: 'Ótimo a Péssimo',
        scale: { min: 1, max: 5 },
        options: [],
        active: true,
        answered: 120,
        counts: {},
        average: 3.4,
        score: 60,
        positives: 50,
        negatives: 30,
        importance: null,
        reasons: [{ id: 'r-fria', label: 'Comida fria', count: 18 }],
      },
    ],
    index: { score: 72, target: 75, sampleSize: 120 },
    daily: [],
    weekly: [],
    criticalMeals: [],
    focusQuestionId: 'q-comida',
    byMeal: [],
    byWeekday: [],
    dishes: { questionId: 'q-comida', items: [] },
    treatment: {
      recebida: 1,
      em_apuracao: 0,
      resolvida: 3,
      averageResolutionDays: 2,
      resolvedWithin7Days: 3,
      openOver7Days: 1,
      oldestOpenDays: 9,
      withAttachments: 0,
    },
    participation: { withAttachments: 0, attachments: 0, sameDay: 100, answersPerEvaluation: 6 },
    production: null,
    ...overrides,
  };
}

describe('AdminMonthlyReport', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 1, 9, 0)); // 01/11/2026
    get.mockReset();
    get.mockImplementation(async (path: string) => {
      if (path.startsWith('/comment-themes')) {
        return {
          from: '2026-10-01',
          to: '2026-10-31',
          previous: { from: '2026-08-31', to: '2026-09-30' },
          comments: 30,
          classified: 20,
          withProblem: 12,
          themes: [
            { id: 't', label: 'Temperatura', count: 9, previous: 4, withProblem: 9, examples: [] },
          ],
          truncated: false,
        };
      }
      return path.includes('from=2026-09-01')
        ? report({ index: { score: 68, target: 75, sampleSize: 90 }, totalEvaluations: 90 })
        : report();
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('abre no mês fechado e compara com o anterior, com frases de resumo', async () => {
    render(<AdminMonthlyReport />);

    expect(await screen.findByText('Relatório mensal — outubro de 2026')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/evaluations/report?from=2026-10-01&to=2026-10-31');
    expect(get).toHaveBeenCalledWith('/evaluations/report?from=2026-09-01&to=2026-09-30');
    expect(get).toHaveBeenCalledWith('/comment-themes/report?from=2026-10-01&to=2026-10-31');

    expect(
      screen.getByText('O índice de satisfação subiu de 68 para 72 (+4), com meta de 75.')
    ).toBeTruthy();
    expect(
      screen.getByText(/pior resultado foi comida \(60; motivo mais citado: comida fria\)/)
    ).toBeTruthy();
    expect(screen.getByText(/1 denúncia do mês segue aberta há mais de 7 dias/)).toBeTruthy();
    expect(screen.getByText(/Temperatura/)).toBeTruthy();
  });

  it('navega para o mês anterior; o mês em andamento sai marcado como parcial', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<AdminMonthlyReport initialMonth="2026-11" />);
    expect(await screen.findByText(/Mês em andamento: números parciais/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Próximo mês' }).disabled).toBe(
      true
    );

    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    expect(await screen.findByText('Relatório mensal — outubro de 2026')).toBeTruthy();
  });
});

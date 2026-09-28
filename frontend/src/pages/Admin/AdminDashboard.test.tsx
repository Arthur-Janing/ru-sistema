// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluationReport } from '../../types';
import { AdminDashboard } from './AdminDashboard';

// RF09/RF11 — indicadores e recorrência dos motivos das respostas negativas.

const get = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args) },
}));

// ResponsiveContainer do Recharts precisa medir o DOM, que o jsdom não tem.
vi.mock('recharts', async (importOriginal) => {
  const original = await importOriginal<typeof import('recharts')>();
  return {
    ...original,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 600, height: 240 }}>{children}</div>
    ),
  };
});

const filters = { from: '2026-09-01', to: '2026-09-30', meal: 'almoco' as const };

const report: EvaluationReport = {
  filters,
  totalEvaluations: 40,
  withComment: 6,
  reports: 2,
  questions: [
    {
      id: 'q-comida',
      code: 'comida',
      dimension: 'Comida',
      prompt: 'Como estava a comida?',
      kind: 'escala',
      active: true,
      answered: 40,
      counts: { otimo: 1, bom: 1, regular: 1, ruim: 20, pessimo: 17 },
      average: 1.8,
      negatives: 37,
      reasons: [
        { id: 'r1', label: 'Temperatura inadequada/comida fria', count: 20 },
        { id: 'r2', label: 'Sabor ou preparo inadequado', count: 9 },
      ],
    },
    {
      id: 'q-geral',
      code: 'experiencia_geral',
      dimension: 'Experiência geral',
      prompt: 'De forma geral?',
      kind: 'escala',
      active: true,
      answered: 40,
      counts: { bom: 40 },
      average: 4,
      negatives: 0,
      reasons: [],
    },
  ],
  daily: [{ date: '2026-09-10', evaluations: 40, averages: { 'q-comida': 1.8, 'q-geral': 4 } }],
};

describe('AdminDashboard', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue(report);
  });
  afterEach(cleanup);

  it('consulta o relatório com os filtros e mostra a recorrência dos motivos', async () => {
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    const section = (await screen.findByText('O que aconteceu nas respostas negativas')).closest(
      'section'
    )!;
    expect(get.mock.calls[0][0]).toBe(
      '/evaluations/report?from=2026-09-01&to=2026-09-30&meal=almoco'
    );
    expect(within(section).getByText(/Almoço · 01\/09\/2026 a 30\/09\/2026/)).toBeTruthy();
    expect(within(section).getByText(/37 respostas Ruim\/Péssimo/)).toBeTruthy();
    expect(within(section).getByText('Temperatura inadequada/comida fria')).toBeTruthy();
    expect(within(section).getByText('20')).toBeTruthy();
    // só indicadores com resposta negativa aparecem nas recorrências
    expect(within(section).queryByText('Experiência geral')).toBeNull();
  });

  it('distribuição tem descrição em texto (não depende só da cor)', async () => {
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);
    expect(
      await screen.findByRole('img', {
        name: 'Ótimo: 1, Bom: 1, Regular: 1, Ruim: 20, Péssimo: 17',
      })
    ).toBeTruthy();
  });
});

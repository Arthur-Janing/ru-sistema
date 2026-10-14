// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluationReport } from '../../types';
import { AdminDashboard } from './AdminDashboard';
import { ESCALA_REPORT_OPTIONS } from '../../test-utils/answerTypes';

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
  reportsOpen: 1,
  questions: [
    {
      id: 'q-comida',
      code: 'comida',
      dimension: 'Comida',
      prompt: 'Como estava a comida?',
      answerTypeName: 'Ótimo a Péssimo',
      scale: { min: 1, max: 5 },
      options: ESCALA_REPORT_OPTIONS,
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
      answerTypeName: 'Ótimo a Péssimo',
      scale: { min: 1, max: 5 },
      options: ESCALA_REPORT_OPTIONS,
      active: true,
      answered: 40,
      counts: { bom: 40 },
      average: 4,
      negatives: 0,
      reasons: [],
    },
  ],
  daily: [{ date: '2026-09-10', evaluations: 40, averages: { 'q-comida': 1.8, 'q-geral': 4 } }],
  focusQuestionId: 'q-geral',
  byMeal: [
    { meal: 'almoco', evaluations: 30, answered: 30, average: 4.2, negatives: 0 },
    { meal: 'jantar', evaluations: 10, answered: 10, average: 2.4, negatives: 5 },
  ],
  byWeekday: [
    {
      weekday: 4, // quinta
      evaluations: 40,
      answered: 40,
      average: 4,
      negatives: 5,
      meals: {
        almoco: { evaluations: 30, answered: 30, average: 4.2, negatives: 0 },
        jantar: { evaluations: 10, answered: 10, average: 2.4, negatives: 5 },
      },
    },
  ],
  dishes: {
    questionId: 'q-comida',
    items: [
      {
        mainDish: 'Frango assado',
        servings: 2,
        evaluations: 25,
        answered: 25,
        average: 1.5,
        negatives: 20,
      },
      { mainDish: 'Lasanha', servings: 1, evaluations: 2, answered: 2, average: 5, negatives: 0 },
    ],
  },
  treatment: {
    recebida: 1,
    em_apuracao: 0,
    resolvida: 1,
    averageResolutionDays: 2.5,
    withAttachments: 1,
  },
  participation: { withAttachments: 3, attachments: 4, sameDay: 30, answersPerEvaluation: 2 },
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

  // RF10 — comparativo com o período imediatamente anterior, do mesmo tamanho
  it('busca o período anterior de mesmo tamanho e mostra a variação', async () => {
    const previous: EvaluationReport = {
      ...report,
      totalEvaluations: 30,
      reports: 5,
      reportsOpen: 0,
      questions: [{ ...report.questions[1], average: 3.5 }],
    };
    get.mockImplementation(async (path: string) =>
      path.includes('from=2026-08-02') ? previous : report
    );

    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    const prevLabel = await screen.findByText(
      'Comparado com o período anterior (02/08/2026 a 31/08/2026).'
    );
    expect(prevLabel).toBeTruthy();
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/evaluations/report?from=2026-09-01&to=2026-09-30&meal=almoco',
      '/evaluations/report?from=2026-08-02&to=2026-08-31&meal=almoco',
    ]);

    // 40 avaliações contra 30; média geral 4,00 contra 3,50; denúncias 2 contra 5
    expect(await screen.findByText('+10')).toBeTruthy();
    // no card de média geral e na linha do indicador na tabela
    expect(screen.getAllByText('+0.50')).toHaveLength(2);
    expect(screen.getByText('−3')).toBeTruthy();
    // indicador sem dados no período anterior
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('"Salvar em PDF" abre a impressão do navegador', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    (await screen.findByRole('button', { name: 'Salvar em PDF' })).click();

    expect(print).toHaveBeenCalledTimes(1);
  });

  it('mostra os recortes por refeição, dia da semana e prato do cardápio', async () => {
    render(
      <AdminDashboard
        filters={{ ...filters, meal: undefined }}
        onFiltersChange={() => {}}
        questions={[]}
      />
    );

    const meals = (await screen.findByText('Por refeição')).closest('section')!;
    expect(within(meals).getByText('Jantar')).toBeTruthy();
    expect(within(meals).getByText('2.40')).toBeTruthy();
    expect(within(meals).getByText('25% das avaliações')).toBeTruthy();

    const weekday = screen.getByText('Dia da semana e refeição').closest('section')!;
    const quinta = within(weekday).getByText('Quinta').closest('tr')!;
    // almoço, jantar e total da quinta; os outros dias ficam vazios
    expect(within(quinta).getByText('4.20')).toBeTruthy();
    expect(within(quinta).getByText('4.00')).toBeTruthy();
    expect(within(weekday).getAllByText('—').length).toBeGreaterThan(0);

    const dishes = screen.getByText('Pratos do cardápio').closest('section')!;
    expect(within(dishes).getByText('Frango assado')).toBeTruthy();
    // prato com menos de 3 respostas não entra no ranking
    expect(within(dishes).queryByText('Lasanha')).toBeNull();
  });

  it('ponto de atenção é o indicador com mais respostas negativas', async () => {
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    const card = (await screen.findByText('Ponto de atenção')).closest<HTMLElement>('.stat-card')!;
    expect(within(card).getByText('Comida')).toBeTruthy();
    expect(
      within(card).getByText(/93% Ruim\/Péssimo · principal motivo: temperatura inadequada/)
    ).toBeTruthy();
    // satisfeitos = Ótimo + Bom na experiência geral (40 de 40)
    const satisfied = screen.getByText('Satisfeitos').closest<HTMLElement>('.stat-card')!;
    expect(within(satisfied).getByText('100%')).toBeTruthy();
  });

  it('andamento das denúncias e participação', async () => {
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    const treatment = (await screen.findByText('Denúncias — andamento')).closest('section')!;
    expect(
      within(treatment).getByRole('img', { name: 'Recebida: 1, Em apuração: 0, Resolvida: 1' })
    ).toBeTruthy();
    expect(within(treatment).getByText('2,5 d')).toBeTruthy();

    const participation = screen.getByRole('heading', { name: 'Participação' }).closest('section')!;
    // 30 de 40 avaliadas no mesmo dia
    expect(within(participation).getByText('75%')).toBeTruthy();
    expect(within(participation).getByText('4 imagens enviadas')).toBeTruthy();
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

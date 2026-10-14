// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluationReport } from '../../types';
import { AdminDashboard } from './AdminDashboard';
import { ESCALA_REPORT_OPTIONS } from '../../test-utils/answerTypes';

// RF09/RF11 — índice de satisfação com meta, resumo executivo, dimensões
// com semáforo, matriz de prioridades, refeições críticas, recortes e SLA.

const get = vi.fn();
const put = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args), put: (...args: unknown[]) => put(...args) },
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
      score: 20,
      positives: 2,
      negatives: 37,
      importance: 0.82,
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
      score: 75,
      positives: 40,
      negatives: 0,
      importance: null,
      reasons: [],
    },
  ],
  index: { score: 58.2, target: 75, sampleSize: 40 },
  daily: [
    {
      date: '2026-09-10',
      evaluations: 40,
      index: 58.2,
      averages: { 'q-comida': 1.8, 'q-geral': 4 },
    },
  ],
  weekly: [
    {
      weekStart: '2026-09-07',
      evaluations: 40,
      index: 58.2,
      averages: { 'q-comida': 1.8, 'q-geral': 4 },
    },
  ],
  criticalMeals: [
    {
      date: '2026-09-10',
      meal: 'almoco',
      evaluations: 12,
      index: 31.5,
      topReason: { label: 'Temperatura inadequada/comida fria', count: 7 },
      mainDish: 'Feijoada',
    },
  ],
  focusQuestionId: 'q-geral',
  byMeal: [
    { meal: 'almoco', evaluations: 30, answered: 30, average: 4.2, negatives: 0, index: 80.2 },
    { meal: 'jantar', evaluations: 10, answered: 10, average: 2.4, negatives: 5, index: 40.2 },
  ],
  byWeekday: [
    {
      weekday: 4, // quinta
      evaluations: 40,
      answered: 40,
      average: 4,
      negatives: 5,
      index: 65,
      meals: {
        almoco: { evaluations: 30, answered: 30, average: 4.2, negatives: 0, index: 72.4 },
        jantar: { evaluations: 10, answered: 10, average: 2.4, negatives: 5, index: 40.2 },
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
        index: 20,
      },
      {
        mainDish: 'Lasanha',
        servings: 1,
        evaluations: 2,
        answered: 2,
        average: 5,
        negatives: 0,
        index: 100,
      },
    ],
  },
  treatment: {
    recebida: 1,
    em_apuracao: 0,
    resolvida: 1,
    averageResolutionDays: 2.5,
    resolvedWithin7Days: 1,
    openOver7Days: 1,
    oldestOpenDays: 9,
    withAttachments: 1,
  },
  participation: { withAttachments: 3, attachments: 4, sameDay: 30, answersPerEvaluation: 2 },
};

describe('AdminDashboard', () => {
  beforeEach(() => {
    get.mockReset();
    put.mockReset();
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
    // o motivo aparece no top geral e no detalhe da dimensão
    expect(within(section).getAllByText(/Temperatura inadequada\/comida fria/)).toHaveLength(2);
    expect(within(section).getAllByText('20')).toHaveLength(2);
  });

  // RF10 — comparativo com o período imediatamente anterior, do mesmo tamanho
  it('busca o período anterior de mesmo tamanho e mostra a variação', async () => {
    const previous: EvaluationReport = {
      ...report,
      totalEvaluations: 30,
      reports: 5,
      reportsOpen: 0,
      index: { score: 50, target: 75, sampleSize: 30 },
      questions: [{ ...report.questions[1], average: 3.5, score: 62.5, positives: 20 }],
    };
    get.mockImplementation(async (path: string) =>
      path.includes('from=2026-08-02') ? previous : report
    );

    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    expect(
      await screen.findByText(/Comparado com o período anterior \(02\/08\/2026 a 31\/08\/2026\)/)
    ).toBeTruthy();
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/evaluations/report?from=2026-09-01&to=2026-09-30&meal=almoco',
      '/evaluations/report?from=2026-08-02&to=2026-08-31&meal=almoco',
    ]);

    // 40 avaliações contra 30; índice 58 contra 50; experiência geral 75 contra 62,5
    expect(await screen.findByText('+10')).toBeTruthy();
    expect(screen.getByText('+8 pts')).toBeTruthy();
    expect(screen.getByText('+13 pts')).toBeTruthy();
    // dimensão sem dados no período anterior
    expect(screen.getAllByText('sem dados no período anterior').length).toBeGreaterThan(0);
    // o resumo executivo escreve a mesma variação
    expect(
      screen.getByText(
        /17 pontos abaixo da meta de 75; subiu 8 pontos em relação ao período anterior/
      )
    ).toBeTruthy();
  });

  it('"Salvar em PDF" abre a impressão do navegador', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    (await screen.findByRole('button', { name: 'Salvar em PDF' })).click();

    expect(print).toHaveBeenCalledTimes(1);
  });

  it('resumo executivo: prioridade, pior refeição e denúncias fora do prazo', async () => {
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    const summary = (await screen.findByText('Resumo executivo')).closest('section')!;
    expect(
      within(summary).getByText(
        /Prioridade: Comida, score 20, entre as que mais pesam na experiência geral\. Principal motivo: temperatura inadequada\/comida fria \(20 menções\)/
      )
    ).toBeTruthy();
    expect(
      within(summary).getByText(
        /Pior refeição: Almoço de quinta, 10\/09, índice 32 em 12 avaliações \(prato: Feijoada\)/
      )
    ).toBeTruthy();
    expect(
      within(summary).getByText(
        /1 denúncia em aberto, 1 há mais de 7 dias \(a mais antiga há 9 dias\)/
      )
    ).toBeTruthy();
  });

  it('dimensões com semáforo contra a meta e matriz de prioridades', async () => {
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    const dims = (await screen.findByText('Dimensões')).closest('section')!;
    // Comida (20) abaixo da meta; Experiência geral (75) na meta — pior primeiro
    const rows = within(dims).getAllByRole('row').slice(1);
    expect(within(rows[0]).getByText('Comida')).toBeTruthy();
    expect(within(rows[0]).getByText('Abaixo da meta')).toBeTruthy();
    expect(within(rows[1]).getByText('Na meta')).toBeTruthy();

    const matrix = screen.getByText('Matriz de prioridades').closest('section')!;
    const row = within(matrix).getByText('Comida').closest('tr')!;
    expect(within(row).getByText('Priorizar')).toBeTruthy();
    expect(within(row).getByText('0.82')).toBeTruthy();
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
    const jantar = within(meals).getByText('Jantar').closest('tr')!;
    expect(within(jantar).getByText('40')).toBeTruthy();
    expect(within(jantar).getByText('Abaixo da meta')).toBeTruthy();
    expect(within(meals).getByText('25% das avaliações')).toBeTruthy();

    const weekday = screen.getByText('Dia da semana e refeição').closest('section')!;
    const quinta = within(weekday).getByText('Quinta').closest('tr')!;
    // almoço, jantar e total da quinta; os outros dias ficam vazios
    expect(within(quinta).getByText('72')).toBeTruthy();
    expect(within(quinta).getByText('65')).toBeTruthy();
    expect(within(weekday).getAllByText('—').length).toBeGreaterThan(0);

    const dishes = screen.getByText('Pratos do cardápio').closest('section')!;
    expect(within(dishes).getByText('Frango assado')).toBeTruthy();
    // prato com menos de 3 respostas não entra no ranking
    expect(within(dishes).queryByText('Lasanha')).toBeNull();

    const critical = screen.getByText('Refeições críticas').closest('section')!;
    expect(within(critical).getByText('Feijoada')).toBeTruthy();
    expect(within(critical).getByText('Temperatura inadequada/comida fria (7)')).toBeTruthy();
  });

  it('andamento das denúncias com SLA e participação', async () => {
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    const treatment = (await screen.findByText('Denúncias — andamento e prazo')).closest(
      'section'
    )!;
    expect(
      within(treatment).getByRole('img', { name: 'Recebida: 1, Em apuração: 0, Resolvida: 1' })
    ).toBeTruthy();
    expect(within(treatment).getByText('2,5 d')).toBeTruthy();
    expect(within(treatment).getByText('1 de 1 em até 7 dias')).toBeTruthy();

    const participation = screen.getByRole('heading', { name: 'Participação' }).closest('section')!;
    // 30 de 40 avaliadas no mesmo dia
    expect(within(participation).getByText('75%')).toBeTruthy();
    expect(within(participation).getByText('4 imagens enviadas')).toBeTruthy();
  });

  it('a meta do índice é editável no card e gravada em /questions/settings', async () => {
    put.mockResolvedValue({ retroDays: 3, satisfactionTarget: 80 });
    const user = userEvent.setup();
    render(<AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} />);

    await user.click(await screen.findByRole('button', { name: 'alterar meta' }));
    const input = screen.getByLabelText('Meta do índice (0 a 100)');
    await user.clear(input);
    await user.type(input, '80');
    await user.click(screen.getByRole('button', { name: 'Salvar meta' }));

    expect(put).toHaveBeenCalledWith('/questions/settings', { satisfactionTarget: 80 });
    const card = screen.getByText('Índice de satisfação').closest<HTMLElement>('.stat-card')!;
    expect(await within(card).findByText(/meta 80/)).toBeTruthy();
    // com meta 80, a experiência geral (75) passa a "Atenção"
    const dims = screen.getByText('Dimensões').closest('section')!;
    expect(within(dims).getByText('Atenção')).toBeTruthy();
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

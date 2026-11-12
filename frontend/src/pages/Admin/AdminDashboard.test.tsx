// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { daysBetween } from '../../lib/dates';
import type { EvaluationReport } from '../../types';
import { AdminDashboard } from './AdminDashboard';
import { ESCALA_REPORT_OPTIONS } from '../../test-utils/answerTypes';

// RF09/RF11 — os 4 números principais, o que precisa de atenção, dimensões
// com semáforo, refeições, pratos e as análises detalhadas recolhidas.

const get = vi.fn();
const put = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    put: (...args: unknown[]) => put(...args),
  },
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

function renderDashboard(props: Partial<React.ComponentProps<typeof AdminDashboard>> = {}) {
  return render(
    <AdminDashboard filters={filters} onFiltersChange={() => {}} questions={[]} {...props} />
  );
}

function section(title: string) {
  return screen.getByRole('heading', { name: title }).closest('section')!;
}

describe('AdminDashboard', () => {
  beforeEach(() => {
    get.mockReset();
    put.mockReset();
    get.mockResolvedValue(report);
  });
  afterEach(cleanup);

  it('consulta o relatório com os filtros e mostra os 4 números principais', async () => {
    renderDashboard();

    await screen.findByText('O que precisa de atenção');
    expect(get.mock.calls[0][0]).toBe(
      '/evaluations/report?from=2026-09-01&to=2026-09-30&meal=almoco'
    );
    const kpi = (label: string) => screen.getByText(label).closest<HTMLElement>('.stat-card')!;
    expect(within(kpi('Índice de satisfação')).getByText('58')).toBeTruthy();
    expect(within(kpi('Avaliações')).getByText('40')).toBeTruthy();
    // motivo mais citado somando todas as dimensões
    const problem = kpi('Principal problema');
    expect(within(problem).getByText('Temperatura inadequada/comida fria')).toBeTruthy();
    expect(within(problem).getByText('20 menções · Comida')).toBeTruthy();
    expect(within(kpi('Denúncias em aberto')).getByText(/1 fora do prazo de 7 dias/)).toBeTruthy();
  });

  // RF10 — comparativo com o período imediatamente anterior, do mesmo tamanho
  it('atalhos de período trocam só as datas e mantêm os outros filtros (RF09)', async () => {
    const onFiltersChange = vi.fn();
    const user = userEvent.setup();
    renderDashboard({ onFiltersChange });

    const periodo = screen.getByRole('group', { name: 'Período' });
    await user.click(within(periodo).getByRole('button', { name: '15 dias' }));

    const next = onFiltersChange.mock.calls.at(-1)![0];
    expect(next).toEqual({ ...filters, from: next.from, to: next.to });
    expect(daysBetween(next.from, next.to)).toBe(14);
  });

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

    renderDashboard();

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
    // índice subiu: não vira alerta
    expect(screen.queryByText(/Índice caiu/)).toBeNull();
  });

  it('queda do índice em relação ao período anterior vira alerta', async () => {
    const previous: EvaluationReport = {
      ...report,
      index: { score: 65, target: 75, sampleSize: 40 },
    };
    get.mockImplementation(async (path: string) =>
      path.includes('from=2026-08-02') ? previous : report
    );

    renderDashboard();

    expect(await screen.findByText('Índice caiu 7 pontos')).toBeTruthy();
    expect(screen.getByText('De 65 para 58 em relação ao período anterior.')).toBeTruthy();
  });

  it('"Salvar em PDF" abre a impressão do navegador', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderDashboard();

    (await screen.findByRole('button', { name: 'Salvar em PDF' })).click();

    expect(print).toHaveBeenCalledTimes(1);
  });

  it('"O que precisa de atenção": denúncias, prioridade, pior refeição e pior prato', async () => {
    const onOpenReports = vi.fn();
    const user = userEvent.setup();
    renderDashboard({ onOpenReports });

    const panel = (await screen.findByText('O que precisa de atenção')).closest('section')!;
    const items = within(panel).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('strong')!.textContent)).toEqual([
      'Urgente: 1 denúncia fora do prazo',
      'Urgente: Comida abaixo da meta: score 20',
      'Urgente: Pior refeição: Almoço de quinta, 10/09 — índice 32',
      'Urgente: Prato pior avaliado: Frango assado — score 13',
    ]);
    expect(
      within(items[0]).getByText(
        'Em aberto há mais de 7 dias, a mais antiga há 9 dias · 1 em aberto no total.'
      )
    ).toBeTruthy();
    expect(
      within(items[1]).getByText(
        'Pesa muito na experiência geral. Principal motivo: temperatura inadequada/comida fria (20 menções).'
      )
    ).toBeTruthy();
    expect(
      within(items[2]).getByText(
        '12 avaliações · prato: Feijoada · motivo mais citado: temperatura inadequada/comida fria'
      )
    ).toBeTruthy();

    await user.click(within(items[0]).getByRole('button', { name: 'Abrir denúncias' }));
    expect(onOpenReports).toHaveBeenCalledTimes(1);
  });

  it('sem nada fora da meta, diz que está tudo em dia', async () => {
    const good: EvaluationReport = {
      ...report,
      reportsOpen: 0,
      index: { score: 90, target: 75, sampleSize: 40 },
      questions: [report.questions[1]],
      criticalMeals: [],
      dishes: { questionId: 'q-geral', items: [] },
      treatment: { ...report.treatment, openOver7Days: 0, oldestOpenDays: null },
    };
    get.mockResolvedValue(good);
    renderDashboard();

    expect(await screen.findByText('Tudo dentro da meta')).toBeTruthy();
  });

  it('dimensões da pior para a melhor, com semáforo e principal motivo', async () => {
    renderDashboard();

    await screen.findByText('O que precisa de atenção');
    const rows = within(section('Dimensões')).getAllByRole('row').slice(1);
    // Comida (20) abaixo da meta; Experiência geral (75) na meta
    expect(within(rows[0]).getByText('Comida')).toBeTruthy();
    expect(within(rows[0]).getByText('Abaixo da meta')).toBeTruthy();
    expect(within(rows[0]).getByText(/Temperatura inadequada\/comida fria/)).toBeTruthy();
    expect(within(rows[1]).getByText('Na meta')).toBeTruthy();
  });

  it('mostra as refeições, as piores do período e os pratos', async () => {
    renderDashboard({ filters: { ...filters, meal: undefined } });

    await screen.findByText('O que precisa de atenção');
    const meals = section('Refeições');
    const jantar = within(meals).getByText('Jantar').closest('li')!;
    expect(within(jantar).getByText('40')).toBeTruthy();
    expect(within(jantar).getByText('Abaixo da meta')).toBeTruthy();
    expect(within(jantar).getByText(/25% do total/)).toBeTruthy();
    expect(within(meals).getByText('Feijoada')).toBeTruthy();
    expect(within(meals).getByText('Temperatura inadequada/comida fria (7)')).toBeTruthy();

    const dishes = section('Pratos do cardápio');
    expect(within(dishes).getByText('Frango assado')).toBeTruthy();
    // prato com menos de 3 respostas não entra no ranking
    expect(within(dishes).queryByText('Lasanha')).toBeNull();
  });

  it('análises detalhadas ficam recolhidas até o operador abrir', async () => {
    const user = userEvent.setup();
    renderDashboard({ filters: { ...filters, meal: undefined } });

    const toggle = await screen.findByRole('button', { name: /Ver análises detalhadas/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Matriz de prioridades')).toBeNull();

    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    const matrix = section('Matriz de prioridades');
    const row = within(matrix).getByText('Comida').closest('tr')!;
    expect(within(row).getByText('Priorizar')).toBeTruthy();
    expect(within(row).getByText('0.82')).toBeTruthy();

    // distribuição tem descrição em texto (não depende só da cor)
    expect(
      within(section('Distribuição das respostas')).getByRole('img', {
        name: 'Ótimo: 1, Bom: 1, Regular: 1, Ruim: 20, Péssimo: 17',
      })
    ).toBeTruthy();

    const quinta = within(section('Dia da semana e refeição')).getByText('Quinta').closest('tr')!;
    // almoço, jantar e total da quinta
    expect(within(quinta).getByText('72')).toBeTruthy();
    expect(within(quinta).getByText('65')).toBeTruthy();

    const reasons = section('O que aconteceu nas respostas negativas');
    expect(within(reasons).getByText(/37 respostas Ruim\/Péssimo/)).toBeTruthy();

    const treatment = section('Denúncias — andamento e prazo');
    expect(
      within(treatment).getByRole('img', { name: 'Recebida: 1, Em apuração: 0, Resolvida: 1' })
    ).toBeTruthy();
    expect(within(treatment).getByText('2,5 d')).toBeTruthy();

    const participation = section('Participação');
    // 30 de 40 avaliadas no mesmo dia
    expect(within(participation).getByText('75%')).toBeTruthy();
    expect(within(participation).getByText('4 imagens enviadas')).toBeTruthy();
  });

  it('a meta do índice é editável no card e gravada em /questions/settings', async () => {
    put.mockResolvedValue({ retroDays: 3, satisfactionTarget: 80 });
    const user = userEvent.setup();
    renderDashboard();

    await user.click(await screen.findByRole('button', { name: 'alterar meta' }));
    const input = screen.getByLabelText('Meta do índice (0 a 100)');
    await user.clear(input);
    await user.type(input, '80');
    await user.click(screen.getByRole('button', { name: 'Salvar meta' }));

    expect(put).toHaveBeenCalledWith('/questions/settings', { satisfactionTarget: 80 });
    const card = screen.getByText('Índice de satisfação').closest<HTMLElement>('.stat-card')!;
    expect(await within(card).findByText(/meta 80/)).toBeTruthy();
    // com meta 80, a experiência geral (75) passa a "Atenção"
    expect(within(section('Dimensões')).getByText('Atenção')).toBeTruthy();
  });
});

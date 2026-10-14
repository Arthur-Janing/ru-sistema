import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Minus, Printer, TrendingDown, TrendingUp, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
import {
  formatResult,
  isPercentScale,
  normalizedScore,
  REPORT_TREATMENT_LABELS,
  resultTone,
} from '../../lib/evaluation';
import { MEAL_LABELS, MEAL_SHORT_LABELS, MEALS } from '../../lib/meals';
import { colors } from '../../styles/theme';
import type {
  AnsweredOption,
  BreakdownStats,
  DishReport,
  EvaluationFilters,
  EvaluationReport,
  Meal,
  Question,
  QuestionReport,
  ReportTreatmentStatus,
  Scale,
} from '../../types';
import { EvaluationFiltersBar } from './EvaluationFiltersBar';
import { filtersQuery, previousPeriod } from './filters';

// Escala divergente do melhor ao pior: dois braços (verde / vermelho, cores
// de sucesso/erro do projeto) com o aço neutro no meio, pela posição da
// pontuação da opção na faixa do tipo (Ótimo 5 → verde … Péssimo 1 →
// vermelho; Sim 1 → verde, Não 0 → vermelho). Opção que indica problema
// nunca fica verde. Contraste baixo nos tons claros é compensado pelos
// números sempre visíveis ao lado.
function optionColor(scale: Scale, option: AnsweredOption) {
  const n = normalizedScore(scale, option.score);
  if (option.negative) return n >= 0.3 ? '#D98C7C' : colors.red;
  if (n >= 0.9) return colors.green;
  if (n >= 0.7) return '#8FAE93';
  if (n > 0.3) return colors.steel;
  if (n > 0.1) return '#D98C7C';
  return colors.red;
}

// Situação da denúncia (RF08): mesmas cores dos badges do Histórico.
const TREATMENT_COLORS: Record<ReportTreatmentStatus, string> = {
  recebida: colors.red,
  em_apuracao: colors.mustard,
  resolvida: colors.green,
};
const TREATMENT_ORDER: ReportTreatmentStatus[] = ['recebida', 'em_apuracao', 'resolvida'];

// Segunda a domingo (o RU de Araranguá abre todos os dias); getUTCDay: 0 = domingo.
const WEEKDAYS: { day: number; label: string }[] = [
  { day: 1, label: 'Segunda' },
  { day: 2, label: 'Terça' },
  { day: 3, label: 'Quarta' },
  { day: 4, label: 'Quinta' },
  { day: 5, label: 'Sexta' },
  { day: 6, label: 'Sábado' },
  { day: 0, label: 'Domingo' },
];

// Mínimo de respostas para um prato entrar no ranking — com menos que isso
// uma única avaliação decide a posição.
const DISH_MIN_ANSWERS = 3;
const DISH_LIST_SIZE = 5;

function shortDate(iso: string) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function percent(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

function resultLabel(q: QuestionReport) {
  return formatResult(q.scale, q.average);
}

// Resultado da pergunta foco num recorte, curto (cabe numa célula).
function focusValue(scale: Scale, average: number | null) {
  return formatResult(scale, average, true);
}

// Faixa do resultado: bom / atenção / ruim — pelas mesmas cores de
// sucesso / destaque / erro do projeto; o número vai sempre escrito junto.
const tone = resultTone;

// "Ruim/Péssimo", "Não"… — as opções que indicam problema no tipo da pergunta
function negativeLabel(q: Pick<QuestionReport, 'options'>) {
  const labels = q.options.filter((o) => o.negative).map((o) => o.label);
  return labels.length > 0 ? labels.join('/') : 'resposta negativa';
}

// Como ler a média do tipo: "média de 1 a 5" ou "% sem problema"
function scaleLegend(scale: Scale) {
  return isPercentScale(scale) ? '% sem problema' : `média de ${scale.min} a ${scale.max}`;
}

function periodLabel(filters: Pick<EvaluationFilters, 'from' | 'to'>) {
  return `${formatDatePtBr(filters.from)} a ${formatDatePtBr(filters.to)}`;
}

function plural(n: number, singular: string, pluralForm: string) {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

interface Props {
  filters: EvaluationFilters;
  onFiltersChange: (filters: EvaluationFilters) => void;
  questions: Question[];
}

interface Loaded {
  query: string;
  report: EvaluationReport | null;
  at: number;
}

// RF09 Dashboard Gerencial / RF11 Gráficos Estatísticos — indicadores por
// dimensão, recorrência dos motivos das respostas negativas, recortes por
// refeição, dia da semana e prato do cardápio, tendência, andamento das
// denúncias e participação, com filtros de período, refeição e indicador.
// RF10 — comparativo com o período anterior e versão para impressão / PDF.
export function AdminDashboard({ filters, onFiltersChange, questions }: Props) {
  // guarda a query que gerou o relatório, para saber se ele está desatualizado
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadedPrevious, setLoadedPrevious] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = filtersQuery({ ...filters, reasonId: undefined });
  const previousFilters = previousPeriod(filters);
  const previousQuery = filtersQuery({ ...previousFilters, reasonId: undefined });

  useEffect(() => {
    let cancelled = false;
    api
      .get<EvaluationReport>(`/evaluations/report?${query}`)
      .then((data) => {
        if (!cancelled) {
          setLoaded({ query, report: data, at: Date.now() });
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o dashboard');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  // período anterior: se falhar, o dashboard segue sem o comparativo
  useEffect(() => {
    let cancelled = false;
    api
      .get<EvaluationReport>(`/evaluations/report?${previousQuery}`)
      .then((data) => {
        if (!cancelled) setLoadedPrevious({ query: previousQuery, report: data, at: Date.now() });
      })
      .catch(() => {
        if (!cancelled) setLoadedPrevious({ query: previousQuery, report: null, at: Date.now() });
      });
    return () => {
      cancelled = true;
    };
  }, [previousQuery]);

  const report = loaded?.query === query ? loaded.report : null;
  const previous = loadedPrevious?.query === previousQuery ? loadedPrevious.report : null;

  return (
    <div className="stack">
      <EvaluationFiltersBar
        filters={filters}
        onChange={onFiltersChange}
        questions={questions}
        showReason={false}
      />

      {error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      {!error && !report && (
        <div className="stack" aria-busy="true">
          <div className="stat-grid">
            <div className="skeleton" style={{ height: 92 }} />
            <div className="skeleton" style={{ height: 92 }} />
            <div className="skeleton" style={{ height: 92 }} />
          </div>
          <div className="skeleton" style={{ height: 260 }} />
        </div>
      )}

      {!error && report && (
        <DashboardBody
          report={report}
          previous={previous}
          previousFilters={previousFilters}
          filters={filters}
          generatedAt={loaded?.at ?? 0}
        />
      )}
    </div>
  );
}

function DashboardBody({
  report,
  previous,
  previousFilters,
  filters,
  generatedAt,
}: {
  report: EvaluationReport;
  previous: EvaluationReport | null;
  previousFilters: EvaluationFilters;
  filters: EvaluationFilters;
  generatedAt: number;
}) {
  const period = periodLabel(filters);
  const scope = `${filters.meal ? MEAL_LABELS[filters.meal] : 'Todas as refeições'} · ${period}`;
  const previousLabel = periodLabel(previousFilters);

  const printHeader = (
    <div className="print-only">
      <h1 style={{ fontSize: '1.3rem' }}>
        Relatório de satisfação — Restaurante Universitário · UFSC Campus Araranguá
      </h1>
      <p className="muted">
        {scope}. Comparado com {previousLabel}. Gerado em{' '}
        {new Date(generatedAt).toLocaleString('pt-BR')}.
      </p>
    </div>
  );

  const toolbar = (
    <div className="section-head no-print">
      <div className="section-head__text">
        <h2>Visão geral</h2>
        <p className="muted">Comparado com o período anterior ({previousLabel}).</p>
      </div>
      <button type="button" className="btn btn-sm btn-secondary" onClick={() => window.print()}>
        <Printer size={16} /> Salvar em PDF
      </button>
    </div>
  );

  if (report.totalEvaluations === 0) {
    return (
      <>
        {printHeader}
        {toolbar}
        <div className="empty-state panel">
          <strong>Sem avaliações</strong>
          <p>Nenhuma avaliação neste período ({scope}).</p>
        </div>
      </>
    );
  }

  const answered = report.questions.reduce((acc, q) => acc + q.answered, 0);
  const negatives = report.questions.reduce((acc, q) => acc + q.negatives, 0);
  const overall =
    report.questions.find((q) => q.code === 'experiencia_geral' && q.average !== null) ??
    report.questions.find((q) => !isPercentScale(q.scale) && q.average !== null);

  const previousAnswered = previous?.questions.reduce((acc, q) => acc + q.answered, 0) ?? 0;
  const previousNegatives = previous?.questions.reduce((acc, q) => acc + q.negatives, 0) ?? 0;
  const previousOverallQuestion = overall
    ? previous?.questions.find((q) => q.code === overall.code)
    : undefined;
  const previousOverall = previousOverallQuestion?.average;

  // "satisfeitos": Ótimo + Bom na experiência geral — o número que a CIAE
  // consegue comunicar sem explicar a média
  const satisfied = overall ? satisfiedPercent(overall) : null;
  const previousSatisfied = previousOverallQuestion
    ? satisfiedPercent(previousOverallQuestion)
    : null;

  // indicador com a maior proporção de respostas negativas
  const attention = report.questions
    .filter((q) => q.answered > 0 && q.negatives > 0)
    .sort((a, b) => percent(b.negatives, b.answered) - percent(a.negatives, a.answered))[0];

  const trendQuestion =
    report.questions.find((q) => q.id === filters.questionId) ?? overall ?? report.questions[0];

  const focus =
    report.questions.find((q) => q.id === report.focusQuestionId) ?? trendQuestion ?? null;

  const withProblems = report.questions
    .filter((q) => q.negatives > 0)
    .sort((a, b) => b.negatives - a.negatives);

  return (
    <>
      {printHeader}
      {toolbar}

      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-card__label">Avaliações</span>
          <span className="stat-card__value">{report.totalEvaluations}</span>
          <span className="stat-card__hint">{scope}</span>
          <Delta
            current={report.totalEvaluations}
            previous={previous ? previous.totalEvaluations : undefined}
            format={(n) => String(Math.round(n))}
          />
        </div>
        {overall && (
          <div className="stat-card stat-card--good">
            <span className="stat-card__label">{overall.dimension}</span>
            <span className="stat-card__value">{overall.average?.toFixed(2)}</span>
            <span className="stat-card__hint">média de 1 (Péssimo) a 5 (Ótimo)</span>
            <Delta
              current={overall.average}
              previous={previous ? (previousOverall ?? null) : undefined}
              format={(n) => n.toFixed(2)}
            />
          </div>
        )}
        {overall && satisfied !== null && (
          <div className="stat-card stat-card--good">
            <span className="stat-card__label">Satisfeitos</span>
            <span className="stat-card__value">{satisfied}%</span>
            <span className="stat-card__hint">
              Ótimo ou Bom em {overall.dimension.toLocaleLowerCase('pt-BR')} ·{' '}
              {(overall.counts.otimo ?? 0) + (overall.counts.bom ?? 0)} de {overall.answered}
            </span>
            <Delta
              current={satisfied}
              previous={previous ? previousSatisfied : undefined}
              format={(n) => `${Math.round(n)} p.p.`}
            />
          </div>
        )}
        <div className="stat-card stat-card--warn">
          <span className="stat-card__label">Respostas negativas</span>
          <span className="stat-card__value">{percent(negatives, answered)}%</span>
          <span className="stat-card__hint">
            {negatives} de {answered} respostas · {report.withComment} com comentário
          </span>
          <Delta
            current={percent(negatives, answered)}
            previous={
              previous
                ? previousAnswered > 0
                  ? percent(previousNegatives, previousAnswered)
                  : null
                : undefined
            }
            format={(n) => `${Math.round(n)} p.p.`}
            higherIsBetter={false}
          />
        </div>
        <div className="stat-card stat-card--bad">
          <span className="stat-card__label">Denúncias</span>
          <span className="stat-card__value">{report.reports}</span>
          <span className="stat-card__hint">
            {report.reports === 0
              ? 'nenhuma no período'
              : report.reportsOpen === 0
                ? 'todas resolvidas'
                : `${report.reportsOpen} em aberto · trate na aba “Denúncias”`}
          </span>
          <Delta
            current={report.reports}
            previous={previous ? previous.reports : undefined}
            format={(n) => String(Math.round(n))}
            higherIsBetter={false}
          />
        </div>
        <div className="stat-card stat-card--warn">
          <span className="stat-card__label">Ponto de atenção</span>
          {attention ? (
            <>
              <span className="stat-card__value stat-card__value--text">{attention.dimension}</span>
              <span className="stat-card__hint">
                {percent(attention.negatives, attention.answered)}% {negativeLabel(attention)} ·{' '}
                {attention.reasons[0]
                  ? `principal motivo: ${attention.reasons[0].label.toLocaleLowerCase('pt-BR')}`
                  : 'sem motivo informado'}
              </span>
            </>
          ) : (
            <>
              <span className="stat-card__value stat-card__value--text">Nenhum</span>
              <span className="stat-card__hint">nenhuma resposta negativa no período</span>
            </>
          )}
        </div>
      </div>

      <IndicatorsPanel questions={report.questions} previous={previous} />

      {focus && report.byMeal.length > 1 && <MealsPanel report={report} focus={focus} />}

      {focus && <WeekdayPanel report={report} focus={focus} filters={filters} />}

      <DishesPanel report={report} />

      <section className="panel stack" aria-labelledby="recorrencias-titulo">
        <div className="panel-head">
          <h2 id="recorrencias-titulo">O que aconteceu nas respostas negativas</h2>
          <span className="muted small">{scope}</span>
        </div>
        {withProblems.length === 0 ? (
          <p className="muted">Nenhuma resposta negativa no período.</p>
        ) : (
          withProblems.map((q) => <Recurrence key={q.id} question={q} />)
        )}
      </section>

      {trendQuestion && <TrendPanel report={report} question={trendQuestion} />}

      <section className="panel">
        <div className="panel-head">
          <h2>Avaliações por dia da refeição</h2>
          <span className="muted small">quantas respostas cada dia recebeu</span>
        </div>
        <div className="chart-box" style={{ height: 220 }}>
          <ResponsiveContainer>
            <BarChart
              data={report.daily.map((d) => ({ ...d, label: shortDate(d.date) }))}
              margin={{ left: -20 }}
            >
              <CartesianGrid stroke={colors.steel} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip cursor={{ fill: colors.paper }} />
              <Bar
                dataKey="evaluations"
                name="Avaliações"
                fill={colors.charcoal}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <TreatmentPanel report={report} />

      <ParticipationPanel report={report} />
    </>
  );
}

// "satisfeitos": opções do terço de cima da faixa (Ótimo + Bom numa escala
// de 1 a 5) — só faz sentido numa escala graduada, não num Sim/Não
function satisfiedPercent(q: QuestionReport): number | null {
  if (isPercentScale(q.scale) || q.answered === 0) return null;
  const satisfied = q.options
    .filter((o) => !o.negative && normalizedScore(q.scale, o.score) >= 0.75)
    .reduce((acc, o) => acc + (q.counts[o.id] ?? 0), 0);
  return percent(satisfied, q.answered);
}

// Variação em relação ao período anterior. `previous` undefined = ainda não
// carregou / falhou (não mostra nada); null = sem dados no período anterior.
function Delta({
  current,
  previous,
  format,
  higherIsBetter = true,
}: {
  current: number | null;
  previous: number | null | undefined;
  format: (n: number) => string;
  higherIsBetter?: boolean;
}) {
  if (previous === undefined) return null;
  if (previous === null || current === null) {
    return <span className="delta delta--flat">sem dados no período anterior</span>;
  }

  const diff = current - previous;
  const flat = Math.abs(diff) < 0.005;
  const better = higherIsBetter ? diff > 0 : diff < 0;
  const Icon = flat ? Minus : diff > 0 ? TrendingUp : TrendingDown;
  const tone = flat ? 'delta--flat' : better ? 'delta--up' : 'delta--down';
  const text = flat ? 'igual' : `${diff > 0 ? '+' : '−'}${format(Math.abs(diff))}`;

  return (
    <span className={`delta ${tone}`}>
      <Icon size={14} aria-hidden="true" />
      {text} <span className="muted">vs. anterior</span>
    </span>
  );
}

// Tabela de indicadores com a distribuição das respostas em barra empilhada.
// A tabela é a "visão em texto" do gráfico: todo número está escrito.
function IndicatorsPanel({
  questions,
  previous,
}: {
  questions: QuestionReport[];
  previous: EvaluationReport | null;
}) {
  const previousByCode = new Map((previous?.questions ?? []).map((q) => [q.code, q]));

  return (
    <section className="panel stack" aria-labelledby="indicadores-titulo">
      <div className="panel-head row--wrap">
        <h2 id="indicadores-titulo">Indicadores</h2>
        <Legend questions={questions} />
      </div>
      <div className="table-wrap">
        <table className="table table--stack">
          <thead>
            <tr>
              <th>Indicador</th>
              <th>Respostas</th>
              <th>Resultado</th>
              {previous && <th>Período anterior</th>}
              <th>Negativas</th>
              <th style={{ minWidth: 180 }}>Distribuição</th>
            </tr>
          </thead>
          <tbody>
            {questions.map((q) => {
              const prev = previousByCode.get(q.code);
              const isScale = !isPercentScale(q.scale);
              return (
                <tr key={q.id}>
                  <td data-label="Indicador" style={{ textAlign: 'left' }}>
                    <strong>{q.dimension}</strong>
                    {!q.active && <span className="muted"> (desativado)</span>}
                  </td>
                  <td data-label="Respostas">{q.answered}</td>
                  <td data-label="Resultado">{resultLabel(q)}</td>
                  {previous && (
                    <td data-label="Período anterior">
                      {prev && prev.average !== null ? (
                        <span className="row row--wrap" style={{ gap: '0.4rem' }}>
                          {resultLabel(prev)}
                          <Delta
                            current={
                              q.average === null
                                ? null
                                : isScale
                                  ? q.average
                                  : normalizedScore(q.scale, q.average) * 100
                            }
                            previous={
                              isScale
                                ? prev.average
                                : normalizedScore(prev.scale, prev.average) * 100
                            }
                            format={(n) => (isScale ? n.toFixed(2) : `${Math.round(n)} p.p.`)}
                          />
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  )}
                  <td data-label="Negativas">
                    {q.negatives} ({percent(q.negatives, q.answered)}%)
                  </td>
                  <td data-label="Distribuição">
                    <Distribution question={q} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Legenda das opções de cada tipo de resposta presente na tabela.
function Legend({ questions }: { questions: QuestionReport[] }) {
  const types = new Map<string, QuestionReport>();
  for (const q of questions) if (!types.has(q.answerTypeName)) types.set(q.answerTypeName, q);
  return (
    <div className="row row--wrap" style={{ gap: 'var(--space-2)' }} aria-label="Legenda">
      {[...types.values()].map((q) => (
        <span key={q.answerTypeName} className="row row--wrap" style={{ gap: 'var(--space-2)' }}>
          {types.size > 1 && <span className="muted small">{q.answerTypeName}:</span>}
          {q.options.map((o) => (
            <span key={o.id} className="chip">
              <span className="chip-dot" style={{ background: optionColor(q.scale, o) }} />
              {o.label}
            </span>
          ))}
        </span>
      ))}
    </div>
  );
}

function Distribution({ question }: { question: QuestionReport }) {
  const options = question.options;
  if (question.answered === 0) return <span className="muted">—</span>;

  const description = options.map((o) => `${o.label}: ${question.counts[o.id] ?? 0}`).join(', ');

  return (
    <div className="distribution" role="img" aria-label={description} title={description}>
      {options.map((o) => {
        const count = question.counts[o.id] ?? 0;
        if (count === 0) return null;
        return (
          <span
            key={o.id}
            style={{ flexGrow: count, background: optionColor(question.scale, o) }}
          />
        );
      })}
    </div>
  );
}

// Resultado de um recorte com a faixa colorida e o número sempre escrito.
function HeatCell({
  scale,
  stats,
  hint,
}: {
  scale: Scale;
  stats: BreakdownStats | undefined;
  hint?: string;
}) {
  if (!stats || stats.evaluations === 0) return <span className="muted">—</span>;
  const t = tone(scale, stats.average);
  return (
    <span className={`heat-cell${t ? ` heat-cell--${t}` : ''}`}>
      <strong>{focusValue(scale, stats.average)}</strong>
      <small>{hint ?? plural(stats.answered, 'resposta', 'respostas')}</small>
    </span>
  );
}

function focusLegend(focus: QuestionReport) {
  return `${focus.dimension} — ${scaleLegend(focus.scale)}`;
}

// Café, almoço e jantar lado a lado: qual refeição concentra as avaliações e
// qual está pior (RF06/RF07 vistos pelo gestor).
function MealsPanel({ report, focus }: { report: EvaluationReport; focus: QuestionReport }) {
  return (
    <section className="panel stack" aria-labelledby="refeicoes-titulo">
      <div className="panel-head">
        <h2 id="refeicoes-titulo">Por refeição</h2>
        <span className="muted small">{focusLegend(focus)}</span>
      </div>
      <div className="table-wrap">
        <table className="table table--stack">
          <thead>
            <tr>
              <th>Refeição</th>
              <th>Avaliações</th>
              <th>Resultado</th>
              <th>Negativas</th>
              <th style={{ minWidth: 160 }}>Participação</th>
            </tr>
          </thead>
          <tbody>
            {report.byMeal.map((m) => {
              const share = percent(m.evaluations, report.totalEvaluations);
              return (
                <tr key={m.meal}>
                  <td data-label="Refeição" style={{ textAlign: 'left' }}>
                    <strong>{MEAL_LABELS[m.meal]}</strong>
                  </td>
                  <td data-label="Avaliações">{m.evaluations}</td>
                  <td data-label="Resultado">
                    <HeatCell scale={focus.scale} stats={m} />
                  </td>
                  <td data-label="Negativas">
                    {m.negatives} ({percent(m.negatives, m.answered)}%)
                  </td>
                  <td data-label="Participação">
                    <span className="share">
                      <span className="share__bar" aria-hidden="true">
                        <span style={{ width: `${share}%` }} />
                      </span>
                      {share}% das avaliações
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Dia da semana × refeição: mostra se o problema é "o jantar de domingo"
// ou "toda segunda-feira" — o RU abre os 7 dias.
function WeekdayPanel({
  report,
  focus,
  filters,
}: {
  report: EvaluationReport;
  focus: QuestionReport;
  filters: EvaluationFilters;
}) {
  const meals: Meal[] = filters.meal
    ? [filters.meal]
    : MEALS.filter((meal) => report.byMeal.some((m) => m.meal === meal));
  const byDay = new Map(report.byWeekday.map((d) => [d.weekday, d]));
  const showTotal = meals.length > 1;

  const description = WEEKDAYS.map(({ day, label }) => {
    const d = byDay.get(day);
    return `${label}: ${d ? `${focusValue(focus.scale, d.average)} (${d.evaluations} avaliações)` : 'sem avaliações'}`;
  }).join('; ');

  return (
    <section className="panel stack" aria-labelledby="semana-titulo">
      <div className="panel-head">
        <h2 id="semana-titulo">Dia da semana e refeição</h2>
        <span className="muted small">{focusLegend(focus)}</span>
      </div>
      <div className="table-wrap">
        <table className="table heat-table">
          <thead>
            <tr>
              <th>Dia</th>
              {meals.map((meal) => (
                <th key={meal}>{MEAL_SHORT_LABELS[meal]}</th>
              ))}
              {showTotal && <th>Todas</th>}
            </tr>
          </thead>
          <tbody>
            {WEEKDAYS.map(({ day, label }) => {
              const d = byDay.get(day);
              return (
                <tr key={day}>
                  <th scope="row">{label}</th>
                  {meals.map((meal) => (
                    <td key={meal}>
                      <HeatCell scale={focus.scale} stats={d?.meals[meal]} />
                    </td>
                  ))}
                  {showTotal && (
                    <td>
                      <HeatCell scale={focus.scale} stats={d} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="visually-hidden">{description}</p>
      <p className="muted small">
        Verde: resultado bom · Amarelo: atenção · Vermelho: ruim. Dias sem avaliação aparecem com
        “—”.
      </p>
    </section>
  );
}

// Pratos do cardápio cruzados com as avaliações da mesma data e refeição:
// o que o RU serviu que foi melhor e pior recebido (RF01/RF03 ↔ RF09).
function DishesPanel({ report }: { report: EvaluationReport }) {
  const question = report.questions.find((q) => q.id === report.dishes.questionId);
  const scale: Scale = question?.scale ?? { min: 1, max: 5 };
  const items = report.dishes.items;
  const ranked = items.filter((d) => d.answered >= DISH_MIN_ANSWERS);

  const legend = question
    ? `${question.dimension} — ${scaleLegend(scale)} · pelo menos ${DISH_MIN_ANSWERS} respostas`
    : '';

  let body: React.ReactNode;
  if (items.length === 0) {
    body = (
      <p className="muted">
        Nenhum prato cadastrado no cardápio deste período com avaliação. Cadastre o cardápio na aba
        Cardápio para cruzar os pratos com as avaliações.
      </p>
    );
  } else if (ranked.length === 0) {
    body = (
      <p className="muted">
        {plural(items.length, 'prato avaliado', 'pratos avaliados')}, mas nenhum com pelo menos{' '}
        {DISH_MIN_ANSWERS} respostas — ainda não dá para ordenar.
      </p>
    );
  } else if (ranked.length <= DISH_LIST_SIZE + 1) {
    body = <DishList title="Pratos avaliados" items={ranked} scale={scale} />;
  } else {
    body = (
      <div className="dish-columns">
        <DishList title="Melhor avaliados" items={ranked.slice(0, DISH_LIST_SIZE)} scale={scale} />
        <DishList
          title="Pior avaliados"
          // nunca repete um prato da lista de melhores (com 9 pratos, 5 + 4)
          items={ranked.slice(Math.max(DISH_LIST_SIZE, ranked.length - DISH_LIST_SIZE)).reverse()}
          scale={scale}
        />
      </div>
    );
  }

  return (
    <section className="panel stack" aria-labelledby="pratos-titulo">
      <div className="panel-head">
        <h2 id="pratos-titulo">Pratos do cardápio</h2>
        <span className="muted small">{legend}</span>
      </div>
      {body}
    </section>
  );
}

function DishList({ title, items, scale }: { title: string; items: DishReport[]; scale: Scale }) {
  return (
    <div className="dish-list">
      <h3 className="dish-list__title">{title}</h3>
      <ol className="dish-list__items">
        {items.map((d) => (
          <li key={d.mainDish}>
            <div className="dish-list__text">
              <strong>{d.mainDish}</strong>
              <span className="muted small">
                {plural(d.servings, 'vez no cardápio', 'vezes no cardápio')} ·{' '}
                {plural(d.answered, 'resposta', 'respostas')} · {percent(d.negatives, d.answered)}%
                negativas
              </span>
            </div>
            <HeatCell
              scale={scale}
              stats={d}
              hint={isPercentScale(scale) ? 'sem problema' : `de ${scale.max}`}
            />
          </li>
        ))}
      </ol>
    </div>
  );
}

// "Comida — 37 avaliações Ruim/Péssimo: 20 temperatura, 9 sabor..." — o
// formato pedido pela CIAE para ver qual problema se repete.
function Recurrence({ question }: { question: QuestionReport }) {
  const max = Math.max(1, ...question.reasons.map((r) => r.count));

  return (
    <div className="recurrence">
      <h3 className="recurrence__title">
        {question.dimension}{' '}
        <span className="muted">
          — {question.negatives} {question.negatives === 1 ? 'resposta' : 'respostas'}{' '}
          {negativeLabel(question)}
        </span>
      </h3>
      {question.reasons.length === 0 ? (
        <p className="muted small">Sem motivo informado.</p>
      ) : (
        <ul className="recurrence__list">
          {question.reasons.map((reason) => (
            <li key={reason.id}>
              <span className="recurrence__count">{reason.count}</span>
              <span className="recurrence__label">{reason.label}</span>
              <span className="recurrence__bar" aria-hidden="true">
                <span style={{ width: `${(reason.count / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TrendPanel({ report, question }: { report: EvaluationReport; question: QuestionReport }) {
  const isScale = !isPercentScale(question.scale);
  const data = report.daily
    .filter((d) => d.averages[question.id] !== undefined)
    .map((d) => ({
      label: shortDate(d.date),
      value: isScale
        ? d.averages[question.id]
        : Math.round(normalizedScore(question.scale, d.averages[question.id]) * 100),
    }));

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>
          Tendência — {question.dimension}{' '}
          <span className="muted" style={{ textTransform: 'none', fontSize: '0.8rem' }}>
            {isScale
              ? `(média diária, ${question.scale.min} a ${question.scale.max})`
              : '(% diário sem problema)'}
          </span>
        </h2>
        <span className="muted small">Troque o indicador no filtro acima</span>
      </div>
      <div className="chart-box" style={{ height: 240 }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ left: -20, right: 8 }}>
            <CartesianGrid stroke={colors.steel} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} />
            <YAxis
              domain={isScale ? [question.scale.min, question.scale.max] : [0, 100]}
              tick={{ fontSize: 11 }}
            />
            <Tooltip
              formatter={(value) => [
                isScale ? Number(value).toFixed(2) : `${value}%`,
                question.dimension,
              ]}
            />
            <Line
              type="monotone"
              dataKey="value"
              name={question.dimension}
              stroke={colors.charcoal}
              strokeWidth={2}
              dot={{ r: 4 }}
              activeDot={{ r: 6 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="visually-hidden">{data.map((d) => `${d.label}: ${d.value}`).join('; ')}</p>
    </section>
  );
}

// RF08 — andamento do tratamento das denúncias: quantas em cada situação,
// tempo médio até resolver e quantas vieram com foto.
function TreatmentPanel({ report }: { report: EvaluationReport }) {
  const { treatment } = report;
  const description = TREATMENT_ORDER.map(
    (s) => `${REPORT_TREATMENT_LABELS[s]}: ${treatment[s]}`
  ).join(', ');

  return (
    <section className="panel stack" aria-labelledby="denuncias-titulo">
      <div className="panel-head">
        <h2 id="denuncias-titulo">Denúncias — andamento</h2>
        <span className="muted small">
          {plural(report.reports, 'denúncia no período', 'denúncias no período')}
        </span>
      </div>
      {report.reports === 0 ? (
        <p className="muted">Nenhuma denúncia no período.</p>
      ) : (
        <>
          <div className="distribution" role="img" aria-label={description} title={description}>
            {TREATMENT_ORDER.map((s) =>
              treatment[s] === 0 ? null : (
                <span key={s} style={{ flexGrow: treatment[s], background: TREATMENT_COLORS[s] }} />
              )
            )}
          </div>
          <div className="kv-grid">
            {TREATMENT_ORDER.map((s) => (
              <div className="kv" key={s}>
                <span className="kv__label">
                  <span className="chip-dot" style={{ background: TREATMENT_COLORS[s] }} />
                  {REPORT_TREATMENT_LABELS[s]}
                </span>
                <span className="kv__value">{treatment[s]}</span>
                <span className="kv__hint">{percent(treatment[s], report.reports)}%</span>
              </div>
            ))}
            <div className="kv">
              <span className="kv__label">Tempo até resolver</span>
              <span className="kv__value">
                {treatment.averageResolutionDays === null
                  ? '—'
                  : `${treatment.averageResolutionDays.toLocaleString('pt-BR')} d`}
              </span>
              <span className="kv__hint">
                {treatment.averageResolutionDays === null
                  ? 'nenhuma resolvida ainda'
                  : 'média das resolvidas, em dias'}
              </span>
            </div>
            <div className="kv">
              <span className="kv__label">Com foto</span>
              <span className="kv__value">{treatment.withAttachments}</span>
              <span className="kv__hint">
                {percent(treatment.withAttachments, report.reports)}% das denúncias
              </span>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

// Participação: o que dá para medir do uso do canal sem identificar ninguém
// (RF14) — ajuda a calibrar o formulário e a janela retroativa.
function ParticipationPanel({ report }: { report: EvaluationReport }) {
  const { participation, totalEvaluations } = report;
  const active = report.questions.filter((q) => q.active);
  const skipped = active
    .filter((q) => q.answered < totalEvaluations)
    .sort((a, b) => a.answered - b.answered)[0];

  return (
    <section className="panel stack" aria-labelledby="participacao-titulo">
      <div className="panel-head">
        <h2 id="participacao-titulo">Participação</h2>
        <span className="muted small">como o canal está sendo usado</span>
      </div>
      <div className="kv-grid">
        <div className="kv">
          <span className="kv__label">Com comentário ou denúncia</span>
          <span className="kv__value">{percent(report.withComment, totalEvaluations)}%</span>
          <span className="kv__hint">
            {report.withComment} de {totalEvaluations} avaliações
          </span>
        </div>
        <div className="kv">
          <span className="kv__label">Com foto</span>
          <span className="kv__value">{participation.withAttachments}</span>
          <span className="kv__hint">
            {plural(participation.attachments, 'imagem enviada', 'imagens enviadas')}
          </span>
        </div>
        <div className="kv">
          <span className="kv__label">Avaliadas no mesmo dia</span>
          <span className="kv__value">{percent(participation.sameDay, totalEvaluations)}%</span>
          <span className="kv__hint">
            {totalEvaluations - participation.sameDay} usaram a janela retroativa
          </span>
        </div>
        <div className="kv">
          <span className="kv__label">Perguntas por avaliação</span>
          <span className="kv__value">
            {participation.answersPerEvaluation === null
              ? '—'
              : participation.answersPerEvaluation.toLocaleString('pt-BR', {
                  maximumFractionDigits: 1,
                })}
          </span>
          <span className="kv__hint">de {active.length} ativas no formulário</span>
        </div>
        <div className="kv">
          <span className="kv__label">Mais pulada</span>
          <span className="kv__value kv__value--text">
            {skipped ? skipped.dimension : 'Nenhuma'}
          </span>
          <span className="kv__hint">
            {skipped
              ? `respondida em ${percent(skipped.answered, totalEvaluations)}% das avaliações`
              : 'todas as perguntas foram respondidas'}
          </span>
        </div>
      </div>
    </section>
  );
}

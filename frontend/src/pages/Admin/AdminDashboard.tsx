import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Minus, Printer, TrendingDown, TrendingUp, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { daysBetween, formatDatePtBr, formatWeekdayLong } from '../../lib/dates';
import {
  formatResult,
  isPercentScale,
  normalizedScore,
  REPORT_TREATMENT_LABELS,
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

// Semáforo: na meta / até 10 pontos abaixo / mais que isso.
type Tone = 'good' | 'warn' | 'bad';
const TONE_LABELS: Record<Tone, string> = {
  good: 'Na meta',
  warn: 'Atenção',
  bad: 'Abaixo da meta',
};
const TONE_COLORS: Record<Tone, string> = {
  good: colors.green,
  warn: colors.mustard,
  bad: colors.red,
};
const WARN_BAND = 10;

// Mínimo de respostas para um prato entrar no ranking — com menos que isso
// uma única avaliação decide a posição.
const DISH_MIN_ANSWERS = 3;
const DISH_LIST_SIZE = 5;
// Abaixo disso a variação entre períodos é mais ruído do que sinal.
const SMALL_SAMPLE = 30;
// Períodos mais longos que isso são lidos por semana, não por dia.
const WEEKLY_FROM_DAYS = 21;
const REPORT_SLA_DAYS = 7;

function shortDate(iso: string) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function percent(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

function fmt(n: number | null) {
  return n === null ? '—' : String(Math.round(n));
}

function toneFor(score: number | null, target: number): Tone | null {
  if (score === null) return null;
  if (score >= target) return 'good';
  if (score >= target - WARN_BAND) return 'warn';
  return 'bad';
}

// Média de uma pergunta (na faixa do tipo dela) na escala única de 0 a 100.
function toScore(scale: Scale, average: number | null | undefined): number | null {
  if (average === null || average === undefined) return null;
  return normalizedScore(scale, average) * 100;
}

// "Ruim/Péssimo", "Não"… — as opções que indicam problema no tipo da pergunta
function negativeLabel(q: Pick<QuestionReport, 'options'>) {
  const labels = q.options.filter((o) => o.negative).map((o) => o.label);
  return labels.length > 0 ? labels.join('/') : 'resposta negativa';
}

function periodLabel(filters: Pick<EvaluationFilters, 'from' | 'to'>) {
  return `${formatDatePtBr(filters.from)} a ${formatDatePtBr(filters.to)}`;
}

function plural(n: number, singular: string, pluralForm: string) {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

function mealSlotLabel(date: string, meal: Meal) {
  return `${MEAL_LABELS[meal]} de ${formatWeekdayLong(date).toLocaleLowerCase('pt-BR')}, ${shortDate(date)}`;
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

// RF09 Dashboard Gerencial / RF11 Gráficos Estatísticos — índice de
// satisfação com meta, resumo executivo, dimensões com semáforo, matriz de
// prioridades (importância × desempenho), tendência, refeições críticas,
// recortes por refeição / dia da semana / prato, motivos, SLA das denúncias
// e participação. RF10 — comparativo com o período anterior e PDF.
export function AdminDashboard({ filters, onFiltersChange, questions }: Props) {
  // guarda a query que gerou o relatório, para saber se ele está desatualizado
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadedPrevious, setLoadedPrevious] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  // meta alterada nesta sessão; vale até o próximo relatório trazer a gravada
  const [targetOverride, setTargetOverride] = useState<number | null>(null);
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
          target={targetOverride ?? report.index.target}
          onTargetChange={setTargetOverride}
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
  target,
  onTargetChange,
}: {
  report: EvaluationReport;
  previous: EvaluationReport | null;
  previousFilters: EvaluationFilters;
  filters: EvaluationFilters;
  generatedAt: number;
  target: number;
  onTargetChange: (target: number) => void;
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
        {scope}. Comparado com {previousLabel}. Meta do índice: {target}. Gerado em{' '}
        {new Date(generatedAt).toLocaleString('pt-BR')}.
      </p>
    </div>
  );

  const toolbar = (
    <div className="section-head no-print">
      <div className="section-head__text">
        <h2>Visão geral</h2>
        <p className="muted">
          Comparado com o período anterior ({previousLabel}). Índice e scores vão de 0 a 100.
        </p>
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
    report.questions.find((q) => q.code === 'experiencia_geral' && q.answered > 0) ??
    report.questions.find((q) => !isPercentScale(q.scale) && q.answered > 0);

  const previousAnswered = previous?.questions.reduce((acc, q) => acc + q.answered, 0) ?? 0;
  const previousNegatives = previous?.questions.reduce((acc, q) => acc + q.negatives, 0) ?? 0;
  const previousOverall = overall
    ? previous?.questions.find((q) => q.code === overall.code)
    : undefined;

  const trendQuestion =
    report.questions.find((q) => q.id === filters.questionId) ?? overall ?? report.questions[0];
  const days = daysBetween(filters.from, filters.to) + 1;
  const indexTone = toneFor(report.index.score, target);

  return (
    <>
      {printHeader}
      {toolbar}

      <div className="stat-grid">
        <div className={`stat-card${indexTone ? ` stat-card--target-${indexTone}` : ''}`}>
          <span className="stat-card__label">Índice de satisfação</span>
          <span className="stat-card__value">{fmt(report.index.score)}</span>
          <span className="stat-card__hint">
            <TargetEditor target={target} onSaved={onTargetChange} /> · média dos scores das
            dimensões
          </span>
          <Delta
            current={report.index.score}
            previous={previous ? previous.index.score : undefined}
            format={(n) => `${fmt(n)} pts`}
          />
        </div>
        {overall && (
          <div className="stat-card stat-card--good">
            <span className="stat-card__label">{overall.dimension}</span>
            <span className="stat-card__value">
              {percent(overall.positives, overall.answered)}%
            </span>
            <span className="stat-card__hint">
              Satisfeitos · {overall.positives} de {overall.answered} · média{' '}
              {formatResult(overall.scale, overall.average)}
            </span>
            <Delta
              current={percent(overall.positives, overall.answered)}
              previous={
                previous
                  ? previousOverall && previousOverall.answered > 0
                    ? percent(previousOverall.positives, previousOverall.answered)
                    : null
                  : undefined
              }
              format={(n) => `${Math.round(n)} p.p.`}
            />
          </div>
        )}
        <div className="stat-card stat-card--warn">
          <span className="stat-card__label">Insatisfação</span>
          <span className="stat-card__value">{percent(negatives, answered)}%</span>
          <span className="stat-card__hint">
            {negatives} de {answered} respostas Ruim/Péssimo ou com problema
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
        <div
          className={`stat-card ${
            report.treatment.openOver7Days > 0
              ? 'stat-card--bad'
              : report.reportsOpen > 0
                ? 'stat-card--warn'
                : 'stat-card--good'
          }`}
        >
          <span className="stat-card__label">Denúncias em aberto</span>
          <span className="stat-card__value">{report.reportsOpen}</span>
          <span className="stat-card__hint">
            {report.reports === 0
              ? 'nenhuma denúncia no período'
              : `${report.treatment.openOver7Days} há mais de ${REPORT_SLA_DAYS} dias · ${plural(
                  report.reports,
                  'denúncia no período',
                  'denúncias no período'
                )}`}
          </span>
          <Delta
            current={report.reports}
            previous={previous ? previous.reports : undefined}
            format={(n) => `${Math.round(n)} denúncias`}
            higherIsBetter={false}
          />
        </div>
        <div className="stat-card">
          <span className="stat-card__label">Avaliações</span>
          <span className="stat-card__value">{report.totalEvaluations}</span>
          <span className="stat-card__hint">
            {(report.totalEvaluations / days).toLocaleString('pt-BR', {
              maximumFractionDigits: 1,
            })}{' '}
            por dia · {percent(report.participation.sameDay, report.totalEvaluations)}% no mesmo dia
            da refeição
            {report.index.sampleSize < SMALL_SAMPLE && ' · amostra pequena'}
          </span>
          <Delta
            current={report.totalEvaluations}
            previous={previous ? previous.totalEvaluations : undefined}
            format={(n) => String(Math.round(n))}
          />
        </div>
      </div>

      <SummaryPanel report={report} previous={previous} target={target} />

      <DimensionsPanel questions={report.questions} previous={previous} target={target} />

      <PriorityPanel report={report} target={target} />

      {trendQuestion && (
        <TrendPanel
          report={report}
          question={trendQuestion}
          target={target}
          weekly={days > WEEKLY_FROM_DAYS}
        />
      )}

      <CriticalMealsPanel report={report} target={target} />

      {report.byMeal.length > 1 && <MealsPanel report={report} target={target} />}

      <WeekdayPanel report={report} filters={filters} target={target} />

      <DishesPanel report={report} target={target} />

      <ReasonsPanel report={report} scope={scope} />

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

// Meta do índice, editável no próprio card (PUT /questions/settings). Quem
// vê o dashboard é admin, então não precisa de outra tela para isso.
function TargetEditor({ target, onSaved }: { target: number; onSaved: (t: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(target));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const value = Number(draft);
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      setError('Informe um inteiro de 0 a 100');
      return;
    }
    setSaving(true);
    try {
      const saved = await api.put<{ satisfactionTarget: number }>('/questions/settings', {
        satisfactionTarget: value,
      });
      onSaved(saved.satisfactionTarget);
      setEditing(false);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a meta');
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <span className="target-editor">
        meta {target}
        <button
          type="button"
          className="btn-link no-print"
          onClick={() => {
            setDraft(String(target));
            setEditing(true);
          }}
        >
          alterar meta
        </button>
      </span>
    );
  }

  return (
    <span className="target-editor no-print">
      <label htmlFor="meta-indice" className="visually-hidden">
        Meta do índice (0 a 100)
      </label>
      <input
        id="meta-indice"
        className="input input--sm"
        type="number"
        min={0}
        max={100}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <button type="button" className="btn btn-sm" onClick={save} disabled={saving}>
        Salvar meta
      </button>
      <button
        type="button"
        className="btn btn-sm btn-secondary"
        onClick={() => setEditing(false)}
        disabled={saving}
      >
        Cancelar
      </button>
      {error && <span className="form-error">{error}</span>}
    </span>
  );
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
  const flat = Math.abs(diff) < 0.5;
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

function StatusChip({ tone }: { tone: Tone | null }) {
  if (!tone) return <span className="muted">—</span>;
  return (
    <span className={`status-chip status-chip--${tone}`}>
      <span className="chip-dot" style={{ background: TONE_COLORS[tone] }} aria-hidden="true" />
      {TONE_LABELS[tone]}
    </span>
  );
}

function ScoreBar({ score, target }: { score: number | null; target: number }) {
  if (score === null) return <span className="muted">—</span>;
  const tone = toneFor(score, target) ?? 'warn';
  return (
    <span className="score-bar" title={`${Math.round(score)} de 100 · meta ${target}`}>
      <span className="score-bar__track" aria-hidden="true">
        <span
          className="score-bar__fill"
          style={{ width: `${Math.max(2, score)}%`, background: TONE_COLORS[tone] }}
        />
        <span className="score-bar__target" style={{ left: `${target}%` }} />
      </span>
      <span className="score-bar__value">{Math.round(score)}</span>
    </span>
  );
}

// ---------- Resumo executivo ----------

type Quadrant = 'priorizar' | 'manter' | 'monitorar' | 'baixa';
const QUADRANT_LABELS: Record<Quadrant, string> = {
  priorizar: 'Priorizar',
  manter: 'Manter',
  monitorar: 'Monitorar',
  baixa: 'Baixa prioridade',
};
const QUADRANT_ORDER: Quadrant[] = ['priorizar', 'manter', 'monitorar', 'baixa'];

interface PriorityPoint {
  id: string;
  dimension: string;
  score: number;
  importance: number;
  quadrant: Quadrant;
}

// Importância = correlação com a experiência geral; desempenho = score.
// A linha vertical é a meta; a horizontal, a mediana das importâncias.
function priorityPoints(report: EvaluationReport, target: number) {
  const points = report.questions.filter(
    (q): q is QuestionReport & { score: number; importance: number } =>
      q.code !== 'experiencia_geral' && q.score !== null && q.importance !== null
  );
  if (points.length === 0) return { points: [] as PriorityPoint[], median: 0 };
  const sorted = points.map((p) => p.importance).sort((a, b) => a - b);
  const median =
    sorted.length % 2 === 1
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return {
    median,
    points: points.map((q) => ({
      id: q.id,
      dimension: q.dimension,
      score: q.score,
      importance: q.importance,
      quadrant: (q.importance >= median
        ? q.score < target
          ? 'priorizar'
          : 'manter'
        : q.score < target
          ? 'monitorar'
          : 'baixa') as Quadrant,
    })),
  };
}

function summaryLines(
  report: EvaluationReport,
  previous: EvaluationReport | null,
  target: number
): string[] {
  const lines: string[] = [];
  const score = report.index.score;

  if (score !== null) {
    const gap = Math.round(score - target);
    let line = `Índice de satisfação em ${fmt(score)}, `;
    line +=
      gap >= 0
        ? `${gap === 0 ? 'exatamente na' : `${gap} pontos acima da`} meta de ${target}`
        : `${Math.abs(gap)} pontos abaixo da meta de ${target}`;
    if (previous?.index.score !== null && previous?.index.score !== undefined) {
      const diff = Math.round(score - previous.index.score);
      line +=
        diff === 0
          ? '; igual ao período anterior.'
          : `; ${diff > 0 ? 'subiu' : 'caiu'} ${Math.abs(diff)} pontos em relação ao período anterior.`;
    } else {
      line += '.';
    }
    lines.push(line);
  }

  const { points } = priorityPoints(report, target);
  const priority = points
    .filter((p) => p.quadrant === 'priorizar')
    .sort((a, b) => b.importance - a.importance || a.score - b.score)[0];
  const weakest = [...report.questions]
    .filter((q) => q.score !== null && q.answered > 0)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0];
  const focusDim = priority
    ? report.questions.find((q) => q.id === priority.id)
    : weakest && weakest.score !== null && weakest.score < target
      ? weakest
      : undefined;
  if (focusDim) {
    const reason = focusDim.reasons[0];
    lines.push(
      `${priority ? 'Prioridade' : 'Dimensão mais fraca'}: ${focusDim.dimension}, score ${fmt(
        focusDim.score
      )}${priority ? ', entre as que mais pesam na experiência geral' : ''}.${
        reason
          ? ` Principal motivo: ${reason.label.toLocaleLowerCase('pt-BR')} (${plural(
              reason.count,
              'menção',
              'menções'
            )}).`
          : ''
      }`
    );
  } else if (score !== null) {
    lines.push('Nenhuma dimensão abaixo da meta.');
  }

  const critical = report.criticalMeals[0];
  if (critical && critical.index !== null && critical.index < target) {
    lines.push(
      `Pior refeição: ${mealSlotLabel(critical.date, critical.meal)}, índice ${fmt(
        critical.index
      )} em ${plural(critical.evaluations, 'avaliação', 'avaliações')}${
        critical.mainDish ? ` (prato: ${critical.mainDish})` : ''
      }.`
    );
  }

  if (report.reportsOpen > 0) {
    const t = report.treatment;
    lines.push(
      `${plural(report.reportsOpen, 'denúncia em aberto', 'denúncias em aberto')}${
        t.openOver7Days > 0
          ? `, ${t.openOver7Days} há mais de ${REPORT_SLA_DAYS} dias (a mais antiga há ${plural(
              t.oldestOpenDays ?? 0,
              'dia',
              'dias'
            )})`
          : ''
      }.`
    );
  } else if (report.reports > 0) {
    lines.push('Todas as denúncias do período foram resolvidas.');
  }

  if (report.index.sampleSize < SMALL_SAMPLE) {
    lines.push(
      `Amostra pequena (${plural(
        report.index.sampleSize,
        'avaliação',
        'avaliações'
      )}): leia as variações com cautela.`
    );
  }

  return lines;
}

function SummaryPanel({
  report,
  previous,
  target,
}: {
  report: EvaluationReport;
  previous: EvaluationReport | null;
  target: number;
}) {
  const lines = summaryLines(report, previous, target);
  return (
    <section className="panel panel--accent stack" aria-labelledby="resumo-titulo">
      <div className="panel-head">
        <h2 id="resumo-titulo">Resumo executivo</h2>
        <span className="muted small">gerado a partir dos números abaixo</span>
      </div>
      <ul className="summary-list">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

// ---------- Dimensões ----------

function DimensionsPanel({
  questions,
  previous,
  target,
}: {
  questions: QuestionReport[];
  previous: EvaluationReport | null;
  target: number;
}) {
  const previousByCode = new Map((previous?.questions ?? []).map((q) => [q.code, q]));
  // do pior para o melhor: o problema aparece primeiro
  const ordered = [...questions].sort(
    (a, b) => (a.score ?? Number.POSITIVE_INFINITY) - (b.score ?? Number.POSITIVE_INFINITY)
  );

  return (
    <section className="panel stack" aria-labelledby="indicadores-titulo">
      <div className="panel-head row--wrap">
        <h2 id="indicadores-titulo">Dimensões</h2>
        <OptionsLegend questions={questions} />
      </div>
      <div className="table-wrap">
        <table className="table table--stack">
          <thead>
            <tr>
              <th>Dimensão</th>
              <th style={{ minWidth: 190 }}>Score (meta {target})</th>
              <th>Situação</th>
              {previous && <th style={{ minWidth: 150 }}>Variação</th>}
              <th>Satisfeitos</th>
              <th>Insatisfeitos</th>
              <th>Respostas</th>
              <th style={{ minWidth: 160 }}>Distribuição</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((q) => {
              const prev = previousByCode.get(q.code);
              return (
                <tr key={q.id}>
                  <td data-label="Dimensão" style={{ textAlign: 'left' }}>
                    <strong>{q.dimension}</strong>
                    {!q.active && <span className="muted"> (desativado)</span>}
                    {isPercentScale(q.scale) && (
                      <span className="muted small"> · % sem problema</span>
                    )}
                  </td>
                  <td data-label="Score">
                    <ScoreBar score={q.score} target={target} />
                  </td>
                  <td data-label="Situação">
                    <StatusChip tone={toneFor(q.score, target)} />
                  </td>
                  {previous && (
                    <td data-label="Variação">
                      <Delta
                        current={q.score}
                        previous={prev ? prev.score : null}
                        format={(n) => `${fmt(n)} pts`}
                      />
                    </td>
                  )}
                  <td data-label="Satisfeitos">{percent(q.positives, q.answered)}%</td>
                  <td data-label="Insatisfeitos">
                    {percent(q.negatives, q.answered)}%
                    <span className="muted small"> ({q.negatives})</span>
                  </td>
                  <td data-label="Respostas">{q.answered}</td>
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
function OptionsLegend({ questions }: { questions: QuestionReport[] }) {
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

// ---------- Matriz de prioridades ----------

const QUADRANT_COLORS: Record<Quadrant, string> = {
  priorizar: colors.red,
  manter: colors.green,
  monitorar: colors.mustard,
  baixa: colors.steel,
};

function PriorityPanel({ report, target }: { report: EvaluationReport; target: number }) {
  const { points, median } = priorityPoints(report, target);
  const ordered = [...points].sort(
    (a, b) =>
      QUADRANT_ORDER.indexOf(a.quadrant) - QUADRANT_ORDER.indexOf(b.quadrant) ||
      b.importance - a.importance
  );

  return (
    <section className="panel stack" aria-labelledby="prioridades-titulo">
      <div className="panel-head">
        <h2 id="prioridades-titulo">Matriz de prioridades</h2>
        <span className="muted small">importância para a experiência geral × score</span>
      </div>
      {points.length === 0 ? (
        <p className="muted">
          Precisa de pelo menos 10 avaliações em que a dimensão e a experiência geral foram
          respondidas juntas para calcular a importância de cada dimensão.
        </p>
      ) : (
        <>
          {points.length >= 2 && (
            <div className="chart-box" style={{ height: 300 }}>
              <ResponsiveContainer>
                <ScatterChart margin={{ top: 24, right: 40, bottom: 8, left: -10 }}>
                  <CartesianGrid stroke={colors.steel} strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    dataKey="score"
                    name="Score"
                    domain={[0, 100]}
                    tick={{ fontSize: 11 }}
                    label={{
                      value: 'Score (0–100)',
                      position: 'insideBottom',
                      offset: -2,
                      fontSize: 11,
                    }}
                  />
                  <YAxis
                    type="number"
                    dataKey="importance"
                    name="Importância"
                    domain={[-0.2, 1]}
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => Number(v).toFixed(1)}
                  />
                  <ReferenceLine x={target} stroke={colors.charcoal} strokeDasharray="4 4" />
                  <ReferenceLine y={median} stroke={colors.charcoal} strokeDasharray="4 4" />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    formatter={(value, name) => [
                      name === 'Importância' ? Number(value).toFixed(2) : Math.round(Number(value)),
                      name,
                    ]}
                    labelFormatter={() => ''}
                  />
                  <Scatter data={points} name="Dimensões">
                    {points.map((p) => (
                      <Cell key={p.id} fill={QUADRANT_COLORS[p.quadrant]} stroke={colors.panel} />
                    ))}
                    <LabelList dataKey="dimension" position="top" style={{ fontSize: 11 }} />
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="table-wrap">
            <table className="table table--stack">
              <thead>
                <tr>
                  <th>Dimensão</th>
                  <th>Quadrante</th>
                  <th>Importância</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((p) => (
                  <tr key={p.id}>
                    <td data-label="Dimensão" style={{ textAlign: 'left' }}>
                      <strong>{p.dimension}</strong>
                    </td>
                    <td data-label="Quadrante">
                      <span className="chip">
                        <span
                          className="chip-dot"
                          style={{ background: QUADRANT_COLORS[p.quadrant] }}
                          aria-hidden="true"
                        />
                        {QUADRANT_LABELS[p.quadrant]}
                      </span>
                    </td>
                    <td data-label="Importância">{p.importance.toFixed(2)}</td>
                    <td data-label="Score">
                      <ScoreBar score={p.score} target={target} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Importância = correlação entre a resposta da dimensão e a da experiência geral na mesma
            avaliação (−1 a 1). <strong>Priorizar</strong>: pesa muito e está abaixo da meta.{' '}
            <strong>Manter</strong>: pesa muito e está na meta. <strong>Monitorar</strong>: abaixo
            da meta, mas pesa menos. <strong>Baixa prioridade</strong>: na meta e pesa menos.
          </p>
        </>
      )}
    </section>
  );
}

// ---------- Tendência ----------

function TrendPanel({
  report,
  question,
  target,
  weekly,
}: {
  report: EvaluationReport;
  question: QuestionReport;
  target: number;
  weekly: boolean;
}) {
  const series = weekly
    ? report.weekly.map((w) => ({
        key: w.weekStart,
        n: w.evaluations,
        index: w.index,
        averages: w.averages,
      }))
    : report.daily.map((d) => ({
        key: d.date,
        n: d.evaluations,
        index: d.index,
        averages: d.averages,
      }));
  const data = series.map((s) => ({
    label: shortDate(s.key),
    n: s.n,
    index: s.index,
    focus: toScore(question.scale, s.averages[question.id]),
  }));

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>
          Tendência{' '}
          <span className="muted" style={{ textTransform: 'none', fontSize: '0.8rem' }}>
            ({weekly ? 'por semana, de segunda a domingo' : 'por dia'} · 0 a 100)
          </span>
        </h2>
        <span className="muted small">Troque o indicador no filtro acima</span>
      </div>
      <div className="chart-box" style={{ height: 260 }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ left: -20, right: 16, top: 8 }}>
            <CartesianGrid stroke={colors.steel} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} />
            <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
            <Tooltip
              formatter={(value, name, item) => [
                `${Math.round(Number(value))}${
                  item?.payload?.n ? ` (${item.payload.n} avaliações)` : ''
                }`,
                name,
              ]}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <ReferenceLine
              y={target}
              stroke={colors.mustard}
              strokeDasharray="6 4"
              label={{ value: `meta ${target}`, position: 'right', fontSize: 11, fill: colors.ink }}
            />
            <Line
              type="monotone"
              dataKey="index"
              name="Índice de satisfação"
              stroke={colors.charcoal}
              strokeWidth={2}
              dot={{ r: 3 }}
              activeDot={{ r: 6 }}
              connectNulls
            />
            <Line
              type="monotone"
              dataKey="focus"
              name={question.dimension}
              stroke={colors.ufscBlue}
              strokeWidth={2}
              strokeDasharray="5 3"
              dot={{ r: 3 }}
              activeDot={{ r: 6 }}
              connectNulls
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="visually-hidden">
        {data
          .map((d) => `${d.label}: índice ${fmt(d.index)}, ${question.dimension} ${fmt(d.focus)}`)
          .join('; ')}
      </p>
    </section>
  );
}

// ---------- Refeições críticas ----------

function CriticalMealsPanel({ report, target }: { report: EvaluationReport; target: number }) {
  const meals = report.criticalMeals.filter((m) => m.index !== null && m.index < target);
  return (
    <section className="panel stack" aria-labelledby="criticas-titulo">
      <div className="panel-head">
        <h2 id="criticas-titulo">Refeições críticas</h2>
        <span className="muted small">piores índices do período · mínimo de 3 avaliações</span>
      </div>
      {meals.length === 0 ? (
        <p className="muted">
          Nenhuma refeição com pelo menos 3 avaliações ficou abaixo da meta neste período.
        </p>
      ) : (
        <div className="table-wrap">
          <table className="table table--stack">
            <thead>
              <tr>
                <th>Refeição</th>
                <th>Índice</th>
                <th>Avaliações</th>
                <th>Principal motivo</th>
                <th>Prato</th>
              </tr>
            </thead>
            <tbody>
              {meals.map((m) => (
                <tr key={`${m.date}|${m.meal}`}>
                  <td data-label="Refeição" style={{ textAlign: 'left' }}>
                    <strong>{MEAL_LABELS[m.meal]}</strong>
                    <span className="muted small">
                      {' '}
                      · {formatWeekdayLong(m.date)}, {formatDatePtBr(m.date)}
                    </span>
                  </td>
                  <td data-label="Índice">
                    <HeatCell
                      stats={{ index: m.index, evaluations: m.evaluations }}
                      target={target}
                      hint="de 100"
                    />
                  </td>
                  <td data-label="Avaliações">{m.evaluations}</td>
                  <td data-label="Principal motivo">
                    {m.topReason ? `${m.topReason.label} (${m.topReason.count})` : '—'}
                  </td>
                  <td data-label="Prato">
                    {m.mainDish ?? <span className="muted">não cadastrado</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------- Recortes: refeição, dia da semana, pratos ----------

// Índice de um recorte com a faixa colorida e o número sempre escrito.
function HeatCell({
  stats,
  target,
  hint,
}: {
  stats: Pick<BreakdownStats, 'index' | 'evaluations'> | undefined;
  target: number;
  hint?: string;
}) {
  if (!stats || stats.evaluations === 0 || stats.index === null) {
    return <span className="muted">—</span>;
  }
  const t = toneFor(stats.index, target);
  return (
    <span className={`heat-cell${t ? ` heat-cell--${t}` : ''}`}>
      <strong>{fmt(stats.index)}</strong>
      <small>{hint ?? plural(stats.evaluations, 'avaliação', 'avaliações')}</small>
    </span>
  );
}

function MealsPanel({ report, target }: { report: EvaluationReport; target: number }) {
  return (
    <section className="panel stack" aria-labelledby="refeicoes-titulo">
      <div className="panel-head">
        <h2 id="refeicoes-titulo">Por refeição</h2>
        <span className="muted small">índice de satisfação (0–100) e participação</span>
      </div>
      <div className="table-wrap">
        <table className="table table--stack">
          <thead>
            <tr>
              <th>Refeição</th>
              <th>Avaliações</th>
              <th>Índice</th>
              <th>Situação</th>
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
                  <td data-label="Índice">
                    <HeatCell stats={m} target={target} hint="de 100" />
                  </td>
                  <td data-label="Situação">
                    <StatusChip tone={toneFor(m.index, target)} />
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
  filters,
  target,
}: {
  report: EvaluationReport;
  filters: EvaluationFilters;
  target: number;
}) {
  const meals: Meal[] = filters.meal
    ? [filters.meal]
    : MEALS.filter((meal) => report.byMeal.some((m) => m.meal === meal));
  const byDay = new Map(report.byWeekday.map((d) => [d.weekday, d]));
  const showTotal = meals.length > 1;

  const description = WEEKDAYS.map(({ day, label }) => {
    const d = byDay.get(day);
    return `${label}: ${d ? `índice ${fmt(d.index)} (${d.evaluations} avaliações)` : 'sem avaliações'}`;
  }).join('; ');

  return (
    <section className="panel stack" aria-labelledby="semana-titulo">
      <div className="panel-head">
        <h2 id="semana-titulo">Dia da semana e refeição</h2>
        <span className="muted small">índice de satisfação (0–100)</span>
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
                      <HeatCell stats={d?.meals[meal]} target={target} />
                    </td>
                  ))}
                  {showTotal && (
                    <td>
                      <HeatCell stats={d} target={target} />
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
        Verde: na meta ({target} ou mais) · Amarelo: até {WARN_BAND} pontos abaixo · Vermelho: mais
        de {WARN_BAND} pontos abaixo. Dias sem avaliação aparecem com “—”.
      </p>
    </section>
  );
}

// Pratos do cardápio cruzados com as avaliações da mesma data e refeição:
// o que o RU serviu que foi melhor e pior recebido (RF01/RF03 ↔ RF09).
function DishesPanel({ report, target }: { report: EvaluationReport; target: number }) {
  const question = report.questions.find((q) => q.id === report.dishes.questionId);
  const scale: Scale = question?.scale ?? { min: 1, max: 5 };
  const items = report.dishes.items;
  const ranked = items.filter((d) => d.answered >= DISH_MIN_ANSWERS);

  const legend = question
    ? `score de ${question.dimension.toLocaleLowerCase('pt-BR')} (0–100) · pelo menos ${DISH_MIN_ANSWERS} respostas`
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
    body = <DishList title="Pratos avaliados" items={ranked} scale={scale} target={target} />;
  } else {
    body = (
      <div className="dish-columns">
        <DishList
          title="Melhor avaliados"
          items={ranked.slice(0, DISH_LIST_SIZE)}
          scale={scale}
          target={target}
        />
        <DishList
          title="Pior avaliados"
          // nunca repete um prato da lista de melhores (com 9 pratos, 5 + 4)
          items={ranked.slice(Math.max(DISH_LIST_SIZE, ranked.length - DISH_LIST_SIZE)).reverse()}
          scale={scale}
          target={target}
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

function DishList({
  title,
  items,
  scale,
  target,
}: {
  title: string;
  items: DishReport[];
  scale: Scale;
  target: number;
}) {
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
                insatisfeitos
              </span>
            </div>
            <HeatCell
              stats={{ index: toScore(scale, d.average), evaluations: d.evaluations }}
              target={target}
              hint="de 100"
            />
          </li>
        ))}
      </ol>
    </div>
  );
}

// ---------- Motivos ----------

// Top problemas do período (todas as dimensões juntas) e o detalhe por
// dimensão: "Comida — 37 respostas Ruim/Péssimo: 20 temperatura, 9 sabor..."
function ReasonsPanel({ report, scope }: { report: EvaluationReport; scope: string }) {
  const withProblems = report.questions
    .filter((q) => q.negatives > 0)
    .sort((a, b) => b.negatives - a.negatives);
  const top = report.questions
    .flatMap((q) =>
      q.reasons.map((r) => ({ ...r, dimension: q.dimension, key: `${q.id}:${r.id}` }))
    )
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const max = Math.max(1, ...top.map((r) => r.count));

  return (
    <section className="panel stack" aria-labelledby="recorrencias-titulo">
      <div className="panel-head">
        <h2 id="recorrencias-titulo">O que aconteceu nas respostas negativas</h2>
        <span className="muted small">{scope}</span>
      </div>
      {withProblems.length === 0 ? (
        <p className="muted">Nenhuma resposta negativa no período.</p>
      ) : (
        <>
          {top.length > 0 && (
            <div className="recurrence">
              <h3 className="recurrence__title">
                Principais problemas <span className="muted">— todas as dimensões</span>
              </h3>
              <ul className="recurrence__list">
                {top.map((r) => (
                  <li key={r.key}>
                    <span className="recurrence__count">{r.count}</span>
                    <span className="recurrence__label">
                      {r.label} <span className="muted small">· {r.dimension}</span>
                    </span>
                    <span className="recurrence__bar" aria-hidden="true">
                      <span style={{ width: `${(r.count / max) * 100}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {withProblems.map((q) => (
            <Recurrence key={q.id} question={q} />
          ))}
        </>
      )}
    </section>
  );
}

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

// ---------- Denúncias e participação ----------

// RF08 — andamento do tratamento das denúncias: situação, SLA de 7 dias,
// tempo médio até resolver e quantas vieram com foto.
function TreatmentPanel({ report }: { report: EvaluationReport }) {
  const { treatment } = report;
  const description = TREATMENT_ORDER.map(
    (s) => `${REPORT_TREATMENT_LABELS[s]}: ${treatment[s]}`
  ).join(', ');

  return (
    <section className="panel stack" aria-labelledby="denuncias-titulo">
      <div className="panel-head">
        <h2 id="denuncias-titulo">Denúncias — andamento e prazo</h2>
        <span className="muted small">
          {plural(report.reports, 'denúncia no período', 'denúncias no período')} · prazo-alvo de{' '}
          {REPORT_SLA_DAYS} dias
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
              <span className="kv__label">Resolvidas no prazo</span>
              <span className="kv__value">
                {treatment.resolvida === 0
                  ? '—'
                  : `${percent(treatment.resolvedWithin7Days, treatment.resolvida)}%`}
              </span>
              <span className="kv__hint">
                {treatment.resolvedWithin7Days} de {treatment.resolvida} em até {REPORT_SLA_DAYS}{' '}
                dias
              </span>
            </div>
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
              <span className="kv__label">Fora do prazo</span>
              <span className="kv__value">{treatment.openOver7Days}</span>
              <span className="kv__hint">
                {treatment.oldestOpenDays === null
                  ? 'nenhuma em aberto'
                  : `em aberto há mais de ${REPORT_SLA_DAYS} dias · a mais antiga há ${plural(
                      treatment.oldestOpenDays,
                      'dia',
                      'dias'
                    )}`}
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

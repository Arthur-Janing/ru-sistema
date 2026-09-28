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
import { TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
import { SCALE_OPTIONS, YES_NO_OPTIONS } from '../../lib/evaluation';
import { MEAL_LABELS } from '../../lib/meals';
import { colors } from '../../styles/theme';
import type {
  AnswerValue,
  EvaluationFilters,
  EvaluationReport,
  Question,
  QuestionReport,
} from '../../types';
import { EvaluationFiltersBar } from './EvaluationFiltersBar';
import { filtersQuery } from './filters';

// Escala divergente Ótimo → Péssimo: dois braços (verde / vermelho, cores de
// sucesso/erro do projeto) com o aço neutro no meio. Contraste baixo nos
// tons claros é compensado pelos números sempre visíveis ao lado.
const ANSWER_COLORS: Record<AnswerValue, string> = {
  otimo: colors.green,
  bom: '#8FAE93',
  regular: colors.steel,
  ruim: '#D98C7C',
  pessimo: colors.red,
  sim: colors.green,
  nao: colors.red,
};

function shortDate(iso: string) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function percent(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

function resultLabel(q: QuestionReport) {
  if (q.average === null) return '—';
  return q.kind === 'escala'
    ? `${q.average.toFixed(2)} de 5`
    : `${Math.round(q.average * 100)}% sem problema`;
}

function negativeLabel(q: Pick<QuestionReport, 'kind'>) {
  return q.kind === 'escala' ? 'Ruim/Péssimo' : 'resposta negativa';
}

interface Props {
  filters: EvaluationFilters;
  onFiltersChange: (filters: EvaluationFilters) => void;
  questions: Question[];
}

// RF09 Dashboard Gerencial / RF11 Gráficos Estatísticos — indicadores por
// dimensão, recorrência dos motivos das respostas negativas e tendência,
// com filtros de período, refeição e indicador.
export function AdminDashboard({ filters, onFiltersChange, questions }: Props) {
  // guarda a query que gerou o relatório, para saber se ele está desatualizado
  const [loaded, setLoaded] = useState<{ query: string; report: EvaluationReport } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = filtersQuery({ ...filters, reasonId: undefined });

  useEffect(() => {
    let cancelled = false;
    api
      .get<EvaluationReport>(`/evaluations/report?${query}`)
      .then((data) => {
        if (!cancelled) {
          setLoaded({ query, report: data });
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

  const report = loaded?.query === query ? loaded.report : null;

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

      {!error && report && <DashboardBody report={report} filters={filters} />}
    </div>
  );
}

function DashboardBody({
  report,
  filters,
}: {
  report: EvaluationReport;
  filters: EvaluationFilters;
}) {
  const period = `${formatDatePtBr(filters.from)} a ${formatDatePtBr(filters.to)}`;
  const scope = `${filters.meal ? MEAL_LABELS[filters.meal] : 'Todas as refeições'} · ${period}`;

  if (report.totalEvaluations === 0) {
    return (
      <div className="empty-state panel">
        <p>Nenhuma avaliação neste período ({scope}).</p>
      </div>
    );
  }

  const answered = report.questions.reduce((acc, q) => acc + q.answered, 0);
  const negatives = report.questions.reduce((acc, q) => acc + q.negatives, 0);
  const overall =
    report.questions.find((q) => q.code === 'experiencia_geral' && q.average !== null) ??
    report.questions.find((q) => q.kind === 'escala' && q.average !== null);

  const trendQuestion =
    report.questions.find((q) => q.id === filters.questionId) ?? overall ?? report.questions[0];

  const withProblems = report.questions
    .filter((q) => q.negatives > 0)
    .sort((a, b) => b.negatives - a.negatives);

  return (
    <>
      <div className="stat-grid">
        <div className="stat-card">
          <span className="badge badge-mustard" style={{ alignSelf: 'flex-start' }}>
            Avaliações
          </span>
          <span className="stat-card__value">{report.totalEvaluations}</span>
          <span className="stat-card__hint">{scope}</span>
        </div>
        {overall && (
          <div className="stat-card">
            <span className="badge badge-green" style={{ alignSelf: 'flex-start' }}>
              {overall.dimension}
            </span>
            <span className="stat-card__value">{overall.average?.toFixed(2)}</span>
            <span className="stat-card__hint">média de 1 (Péssimo) a 5 (Ótimo)</span>
          </div>
        )}
        <div className="stat-card">
          <span className="badge badge-red" style={{ alignSelf: 'flex-start' }}>
            Respostas negativas
          </span>
          <span className="stat-card__value">{percent(negatives, answered)}%</span>
          <span className="stat-card__hint">
            {negatives} de {answered} respostas · {report.withComment} com comentário
          </span>
        </div>
        <div className="stat-card">
          <span className="badge badge-red" style={{ alignSelf: 'flex-start' }}>
            Denúncias
          </span>
          <span className="stat-card__value">{report.reports}</span>
          <span className="stat-card__hint">
            veja no Histórico, filtrando por “Só com denúncia”
          </span>
        </div>
      </div>

      <IndicatorsPanel questions={report.questions} />

      <section className="panel stack" aria-labelledby="recorrencias-titulo">
        <div className="panel-head">
          <h2 id="recorrencias-titulo">O que aconteceu nas respostas negativas</h2>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            {scope}
          </span>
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
        </div>
        <div style={{ width: '100%', height: 220 }}>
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
    </>
  );
}

// Tabela de indicadores com a distribuição das respostas em barra empilhada.
// A tabela é a "visão em texto" do gráfico: todo número está escrito.
function IndicatorsPanel({ questions }: { questions: QuestionReport[] }) {
  return (
    <section className="panel stack" aria-labelledby="indicadores-titulo">
      <div className="panel-head row--wrap">
        <h2 id="indicadores-titulo">Indicadores</h2>
        <div className="row row--wrap" style={{ gap: 'var(--space-2)' }} aria-label="Legenda">
          {SCALE_OPTIONS.map((o) => (
            <span key={o.value} className="chip">
              <span className="chip-dot" style={{ background: ANSWER_COLORS[o.value] }} />
              {o.label}
            </span>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table className="table table--stack">
          <thead>
            <tr>
              <th>Indicador</th>
              <th>Respostas</th>
              <th>Resultado</th>
              <th>Negativas</th>
              <th style={{ minWidth: 180 }}>Distribuição</th>
            </tr>
          </thead>
          <tbody>
            {questions.map((q) => (
              <tr key={q.id}>
                <td data-label="Indicador" style={{ textAlign: 'left' }}>
                  <strong>{q.dimension}</strong>
                  {!q.active && <span className="muted"> (desativado)</span>}
                </td>
                <td data-label="Respostas">{q.answered}</td>
                <td data-label="Resultado">{resultLabel(q)}</td>
                <td data-label="Negativas">
                  {q.negatives} ({percent(q.negatives, q.answered)}%)
                </td>
                <td data-label="Distribuição">
                  <Distribution question={q} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Distribution({ question }: { question: QuestionReport }) {
  const options = question.kind === 'escala' ? SCALE_OPTIONS : YES_NO_OPTIONS;
  if (question.answered === 0) return <span className="muted">—</span>;

  const description = options.map((o) => `${o.label}: ${question.counts[o.value] ?? 0}`).join(', ');

  return (
    <div className="distribution" role="img" aria-label={description} title={description}>
      {options.map((o) => {
        const count = question.counts[o.value] ?? 0;
        if (count === 0) return null;
        return (
          <span key={o.value} style={{ flexGrow: count, background: ANSWER_COLORS[o.value] }} />
        );
      })}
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
        <p className="muted" style={{ fontSize: '0.85rem' }}>
          Sem motivo informado.
        </p>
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
  const isScale = question.kind === 'escala';
  const data = report.daily
    .filter((d) => d.averages[question.id] !== undefined)
    .map((d) => ({
      label: shortDate(d.date),
      value: isScale ? d.averages[question.id] : Math.round(d.averages[question.id] * 100),
    }));

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>
          Tendência — {question.dimension}{' '}
          <span className="muted" style={{ textTransform: 'none', fontSize: '0.8rem' }}>
            {isScale ? '(média diária, 1 a 5)' : '(% diário sem problema)'}
          </span>
        </h2>
        <span className="muted" style={{ fontSize: '0.8rem' }}>
          Troque o indicador no filtro acima
        </span>
      </div>
      <div style={{ width: '100%', height: 240 }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ left: -20, right: 8 }}>
            <CartesianGrid stroke={colors.steel} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} />
            <YAxis domain={isScale ? [1, 5] : [0, 100]} tick={{ fontSize: 11 }} />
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

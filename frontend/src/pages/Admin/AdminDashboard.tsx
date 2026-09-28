import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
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
import { MEAL_LABELS, MEALS } from '../../lib/meals';
import { colors } from '../../styles/theme';
import type { Meal, ReviewSummary } from '../../types';

const COLORS: Record<Meal, string> = {
  cafe: colors.coffee,
  almoco: colors.mustard,
  jantar: colors.green,
};

// RF09 Dashboard Gerencial / RF11 Gráficos Estatísticos — consome
// GET /reviews/summary (médias de nota por data/refeição).
export function AdminDashboard() {
  const [summary, setSummary] = useState<ReviewSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<ReviewSummary[]>('/reviews/summary')
      .then(setSummary)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o dashboard')
      )
      .finally(() => setLoading(false));
  }, []);

  const chartData = useMemo(() => {
    const byDate = new Map<
      string,
      { date: string; totalAvaliacoes: number } & Partial<Record<Meal, number>>
    >();

    for (const row of summary) {
      const entry = byDate.get(row.date) ?? { date: row.date, totalAvaliacoes: 0 };
      entry[row.meal] = row.averageRating;
      entry.totalAvaliacoes += row.count;
      byDate.set(row.date, entry);
    }

    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((row) => ({ ...row, label: formatDatePtBr(row.date) }));
  }, [summary]);

  const totals = useMemo(() => {
    const totalReviews = summary.reduce((acc, row) => acc + row.count, 0);
    const weightedSum = summary.reduce((acc, row) => acc + row.averageRating * row.count, 0);
    const overallAverage =
      totalReviews > 0 ? Math.round((weightedSum / totalReviews) * 100) / 100 : 0;

    const byMeal = Object.fromEntries(MEALS.map((meal) => [meal, { sum: 0, count: 0 }])) as Record<
      Meal,
      { sum: number; count: number }
    >;
    for (const row of summary) {
      byMeal[row.meal].sum += row.averageRating * row.count;
      byMeal[row.meal].count += row.count;
    }
    const mealAverage = (meal: Meal) =>
      byMeal[meal].count > 0 ? byMeal[meal].sum / byMeal[meal].count : 0;

    // em caso de empate, fica a refeição que vem antes no dia
    const bestMeal = MEALS.reduce((best, meal) =>
      mealAverage(meal) > mealAverage(best) ? meal : best
    );

    return {
      totalReviews,
      overallAverage,
      bestMeal,
      bestMealAverage: mealAverage(bestMeal),
    };
  }, [summary]);

  if (loading) {
    return (
      <div className="stack" aria-busy="true">
        <div className="stat-grid">
          <div className="skeleton" style={{ height: 92 }} />
          <div className="skeleton" style={{ height: 92 }} />
          <div className="skeleton" style={{ height: 92 }} />
        </div>
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    );
  }

  if (error) {
    return (
      <p className="notice notice--error">
        <TriangleAlert size={18} />
        {error}
      </p>
    );
  }

  if (summary.length === 0) {
    return (
      <div className="empty-state panel">
        <p>Ainda não há avaliações registradas.</p>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="stat-grid">
        <div className="stat-card">
          <span className="badge badge-mustard" style={{ alignSelf: 'flex-start' }}>
            Total
          </span>
          <span className="stat-card__value">{totals.totalReviews}</span>
          <span className="stat-card__hint">avaliações recebidas no período</span>
        </div>
        <div className="stat-card">
          <span className="badge badge-green" style={{ alignSelf: 'flex-start' }}>
            Nota média geral
          </span>
          <span className="stat-card__value">{totals.overallAverage.toFixed(2)}</span>
          <span className="stat-card__hint">de 5 estrelas, ponderada por volume</span>
        </div>
        <div className="stat-card">
          <span className="badge badge-mustard" style={{ alignSelf: 'flex-start' }}>
            Melhor avaliada
          </span>
          <span className="stat-card__value">{MEAL_LABELS[totals.bestMeal]}</span>
          <span className="stat-card__hint">média {totals.bestMealAverage.toFixed(2)}</span>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Nota média por dia</h2>
          <div className="row" style={{ gap: 'var(--space-3)' }}>
            {MEALS.map((meal) => (
              <span key={meal} className="chip">
                <span className="chip-dot" style={{ background: COLORS[meal] }} />{' '}
                {MEAL_LABELS[meal]}
              </span>
            ))}
          </div>
        </div>
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <LineChart data={chartData} margin={{ left: -20 }}>
              <CartesianGrid stroke={colors.steel} strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 5]} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ display: 'none' }} />
              {MEALS.map((meal) => (
                <Line
                  key={meal}
                  type="monotone"
                  dataKey={meal}
                  name={MEAL_LABELS[meal]}
                  stroke={COLORS[meal]}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Volume de avaliações por dia</h2>
        </div>
        <div style={{ width: '100%', height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={chartData} margin={{ left: -20 }}>
              <CartesianGrid stroke={colors.steel} strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar
                dataKey="totalAvaliacoes"
                name="Avaliações"
                fill={colors.charcoal}
                radius={[2, 2, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

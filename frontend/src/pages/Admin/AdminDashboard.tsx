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
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
import { colors } from '../../styles/theme';
import type { ReviewSummary } from '../../types';

const COLORS = { almoco: colors.mustard, jantar: colors.green };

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
      { date: string; almoco?: number; jantar?: number; totalAvaliacoes: number }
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
    return { totalReviews, overallAverage };
  }, [summary]);

  if (loading) return <p className="muted">Carregando dashboard…</p>;
  if (error) return <p className="error-text">{error}</p>;

  if (summary.length === 0) {
    return <p className="muted">Ainda não há avaliações registradas.</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
        <div className="panel">
          <span className="badge badge-mustard">Total de avaliações</span>
          <p style={{ fontSize: '2rem', fontFamily: 'var(--font-display)' }}>
            {totals.totalReviews}
          </p>
        </div>
        <div className="panel">
          <span className="badge badge-green">Nota média geral</span>
          <p style={{ fontSize: '2rem', fontFamily: 'var(--font-display)' }}>
            {totals.overallAverage.toFixed(2)}
          </p>
        </div>
      </div>

      <div className="panel">
        <h2 style={{ fontSize: '1rem', marginBottom: '0.75rem' }}>Nota média por dia</h2>
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <LineChart data={chartData} margin={{ left: -20 }}>
              <CartesianGrid stroke={colors.steel} strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 5]} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Line
                type="monotone"
                dataKey="almoco"
                name="Almoço"
                stroke={COLORS.almoco}
                strokeWidth={2}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="jantar"
                name="Jantar"
                stroke={COLORS.jantar}
                strokeWidth={2}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="panel">
        <h2 style={{ fontSize: '1rem', marginBottom: '0.75rem' }}>Volume de avaliações por dia</h2>
        <div style={{ width: '100%', height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={chartData} margin={{ left: -20 }}>
              <CartesianGrid stroke={colors.steel} strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="totalAvaliacoes" name="Avaliações" fill={colors.charcoal} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

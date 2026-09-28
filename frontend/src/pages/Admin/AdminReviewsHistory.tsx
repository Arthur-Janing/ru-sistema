import { useEffect, useState } from 'react';
import { Download, History, TriangleAlert } from 'lucide-react';
import { api, ApiError, downloadAuthenticated } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
import { MEAL_LABELS } from '../../lib/meals';
import { RatingStars } from '../../components/RatingStars';
import type { Review } from '../../types';

// RF10 Relatórios / RF13 Exportação de Dados (CSV) / RF16 Histórico.
export function AdminReviewsHistory() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    api
      .get<Review[]>('/reviews')
      .then(setReviews)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o histórico')
      )
      .finally(() => setLoading(false));
  }, []);

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      const filename = `avaliacoes-${new Date().toISOString().slice(0, 10)}.csv`;
      await downloadAuthenticated('/reviews/export', filename);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível exportar o CSV.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="stack">
      <div className="row row--between">
        <h2 style={{ fontSize: '1rem' }}>Histórico de avaliações</h2>
        <button
          className="btn btn-sm"
          onClick={handleExport}
          disabled={exporting || reviews.length === 0}
        >
          <Download size={16} /> {exporting ? 'Exportando…' : 'Exportar CSV'}
        </button>
      </div>

      {error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      <div className="panel" style={{ padding: 0 }}>
        {loading ? (
          <div className="stack--tight" style={{ padding: 'var(--space-4)' }} aria-busy="true">
            <div className="skeleton" style={{ height: 32 }} />
            <div className="skeleton" style={{ height: 32 }} />
            <div className="skeleton" style={{ height: 32 }} />
          </div>
        ) : reviews.length === 0 ? (
          <div className="empty-state">
            <History size={28} />
            <p>Nenhuma avaliação registrada ainda.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table table--stack">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Refeição</th>
                  <th>Nota</th>
                  <th>Comentário</th>
                  <th>Anônima</th>
                </tr>
              </thead>
              <tbody>
                {reviews.map((review) => (
                  <tr key={review.id}>
                    <td data-label="Data">{formatDatePtBr(review.date)}</td>
                    <td data-label="Refeição">{MEAL_LABELS[review.meal]}</td>
                    <td data-label="Nota">
                      <RatingStars value={review.rating} readOnly size={15} showLegend={false} />
                    </td>
                    <td data-label="Comentário" style={{ textAlign: 'left', maxWidth: 320 }}>
                      {review.comment ?? <span className="muted">—</span>}
                    </td>
                    <td data-label="Anônima">{review.anonymous ? 'Sim' : 'Não'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

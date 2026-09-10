import { useEffect, useState, type CSSProperties } from 'react';
import { Download } from 'lucide-react';
import { api, ApiError, downloadAuthenticated } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ fontSize: '1rem' }}>Histórico de avaliações</h2>
        <button className="btn" onClick={handleExport} disabled={exporting}>
          <Download size={16} /> {exporting ? 'Exportando…' : 'Exportar CSV'}
        </button>
      </div>

      {error && <p className="error-text">{error}</p>}

      <div className="panel" style={{ padding: 0, overflowX: 'auto' }}>
        {loading ? (
          <p className="muted" style={{ padding: '1rem' }}>
            Carregando…
          </p>
        ) : reviews.length === 0 ? (
          <p className="muted" style={{ padding: '1rem' }}>
            Nenhuma avaliação registrada ainda.
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr style={{ background: 'var(--color-steel)', textAlign: 'left' }}>
                <th style={cellStyle}>Data</th>
                <th style={cellStyle}>Refeição</th>
                <th style={cellStyle}>Nota</th>
                <th style={cellStyle}>Comentário</th>
                <th style={cellStyle}>Anônima</th>
              </tr>
            </thead>
            <tbody>
              {reviews.map((review) => (
                <tr key={review.id} style={{ borderBottom: '1px solid var(--color-steel)' }}>
                  <td style={cellStyle}>{formatDatePtBr(review.date)}</td>
                  <td style={cellStyle}>{review.meal === 'almoco' ? 'Almoço' : 'Jantar'}</td>
                  <td style={cellStyle}>{review.rating} ★</td>
                  <td style={cellStyle}>{review.comment ?? <span className="muted">—</span>}</td>
                  <td style={cellStyle}>{review.anonymous ? 'Sim' : 'Não'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

const cellStyle: CSSProperties = { padding: '0.5rem 0.75rem' };

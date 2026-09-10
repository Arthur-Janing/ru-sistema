import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../hooks/useAuth';
import { todayISO } from '../../lib/dates';
import { RatingStars } from '../../components/RatingStars';
import type { Meal } from '../../types';

// RF05 Pesquisa de Satisfação / RF06 Avaliação do Almoço / RF07 Avaliação do
// Jantar / RF08 Comentários / RF14 Pesquisa Anônima.
export function AvaliarPage() {
  const { user } = useAuth();

  const [date, setDate] = useState(todayISO());
  const [meal, setMeal] = useState<Meal>('almoco');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [anonymous, setAnonymous] = useState(!user);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (rating < 1) {
      setError('Selecione uma nota de 1 a 5 estrelas.');
      return;
    }

    setSubmitting(true);
    try {
      // Sem token, a API já trata como anônimo — o toggle só importa para
      // quem está logado e quer preservar o anonimato mesmo assim.
      await api.post(
        '/reviews',
        { date, meal, rating, comment: comment.trim() || undefined, anonymous: !user || anonymous },
        { auth: !anonymous }
      );
      setSuccess(true);
      setRating(0);
      setComment('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível enviar sua avaliação.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1rem' }}>
      <header>
        <h1 style={{ fontSize: '1.4rem' }}>Avaliar refeição</h1>
        <p className="muted">Sua opinião ajuda a melhorar o cardápio do RU.</p>
      </header>

      <form
        onSubmit={handleSubmit}
        className="panel"
        style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
          <div className="field">
            <label htmlFor="review-date">Data</label>
            <input
              id="review-date"
              type="date"
              className="input"
              value={date}
              max={todayISO()}
              onChange={(e) => setDate(e.target.value || todayISO())}
            />
          </div>

          <div className="field">
            <label htmlFor="review-meal">Refeição</label>
            <select
              id="review-meal"
              className="input"
              value={meal}
              onChange={(e) => setMeal(e.target.value as Meal)}
            >
              <option value="almoco">Almoço</option>
              <option value="jantar">Jantar</option>
            </select>
          </div>
        </div>

        <div className="field">
          <label>Nota</label>
          <RatingStars value={rating} onChange={setRating} />
        </div>

        <div className="field">
          <label htmlFor="review-comment">Comentário (opcional)</label>
          <textarea
            id="review-comment"
            className="input"
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Conte o que achou da refeição…"
          />
        </div>

        {user ? (
          <label
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}
          >
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(e) => setAnonymous(e.target.checked)}
            />
            Enviar de forma anônima
          </label>
        ) : (
          <p className="muted">Você não está logado — esta avaliação será enviada como anônima.</p>
        )}

        {error && <p className="error-text">{error}</p>}
        {success && <p className="success-text">Avaliação enviada. Obrigado pelo retorno!</p>}

        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? 'Enviando…' : 'Enviar avaliação'}
        </button>
      </form>
    </div>
  );
}

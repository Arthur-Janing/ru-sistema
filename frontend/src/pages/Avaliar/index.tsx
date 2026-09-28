import { useState, type FormEvent } from 'react';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../hooks/useAuth';
import { todayISO } from '../../lib/dates';
import { RatingStars } from '../../components/RatingStars';
import { MEAL_LABELS, MEAL_SHORT_LABELS, MEALS } from '../../lib/meals';
import type { Meal } from '../../types';

const COMMENT_MAX = 280;

// RF05 Pesquisa de Satisfação / RF06 Avaliação do Almoço / RF07 Avaliação do
// Jantar (e do café da manhã, mesmo fluxo) / RF08 Comentários / RF14 Pesquisa Anônima.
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
    <div className="page">
      <header className="page-head">
        <h1>Avaliar refeição</h1>
        <p className="muted">Sua opinião ajuda a melhorar o cardápio do RU.</p>
      </header>

      <form onSubmit={handleSubmit} className="panel stack">
        <div className="grid-2">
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
            <label id="review-meal-label">Refeição</label>
            <div className="segmented" role="group" aria-labelledby="review-meal-label">
              {MEALS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={meal === option}
                  aria-label={MEAL_LABELS[option]}
                  onClick={() => setMeal(option)}
                >
                  {MEAL_SHORT_LABELS[option]}
                </button>
              ))}
            </div>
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
            maxLength={COMMENT_MAX}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Conte o que achou da refeição…"
          />
          <span className="muted" style={{ alignSelf: 'flex-end', fontSize: '0.75rem' }}>
            {comment.length}/{COMMENT_MAX}
          </span>
        </div>

        {user ? (
          <label className="checkbox-field">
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

        {error && (
          <p className="notice notice--error">
            <TriangleAlert size={18} />
            {error}
          </p>
        )}
        {success && (
          <p className="notice notice--success">
            <CircleCheck size={18} />
            Avaliação enviada. Obrigado pelo retorno!
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
          {submitting ? 'Enviando…' : 'Enviar avaliação'}
        </button>
      </form>
    </div>
  );
}

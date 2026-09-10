import { Star } from 'lucide-react';
import { colors } from '../styles/theme';

interface RatingStarsProps {
  value: number;
  onChange?: (value: number) => void;
  size?: number;
  readOnly?: boolean;
}

// RF06/RF07 — seletor de nota (1 a 5) reaproveitado para almoço e jantar.
export function RatingStars({ value, onChange, size = 28, readOnly = false }: RatingStarsProps) {
  return (
    <div
      style={{ display: 'flex', gap: '0.25rem' }}
      role={readOnly ? undefined : 'radiogroup'}
      aria-label="Nota de 1 a 5"
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= value;
        return (
          <button
            key={star}
            type="button"
            disabled={readOnly}
            onClick={() => onChange?.(star)}
            aria-label={`${star} de 5 estrelas`}
            aria-pressed={filled}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: readOnly ? 'default' : 'pointer',
              lineHeight: 0,
            }}
          >
            <Star
              size={size}
              color={filled ? colors.mustard : colors.steel}
              fill={filled ? colors.mustard : 'none'}
              strokeWidth={1.5}
            />
          </button>
        );
      })}
    </div>
  );
}

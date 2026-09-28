import { useState } from 'react';
import { Star } from 'lucide-react';
import { colors } from '../styles/theme';

interface RatingStarsProps {
  value: number;
  onChange?: (value: number) => void;
  size?: number;
  readOnly?: boolean;
  showLegend?: boolean;
}

const LEGEND: Record<number, string> = {
  1: 'Péssimo',
  2: 'Ruim',
  3: 'Regular',
  4: 'Bom',
  5: 'Ótimo',
};

// RF06/RF07 — seletor de nota (1 a 5) reaproveitado para café da manhã, almoço e jantar.
export function RatingStars({
  value,
  onChange,
  size = 30,
  readOnly = false,
  showLegend = true,
}: RatingStarsProps) {
  const [hovered, setHovered] = useState(0);
  const preview = hovered || value;

  return (
    <div
      className="stack--tight"
      style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}
    >
      <div
        style={{ display: 'flex', gap: '0.25rem' }}
        role={readOnly ? undefined : 'radiogroup'}
        aria-label="Nota de 1 a 5"
        onMouseLeave={() => setHovered(0)}
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = star <= preview;
          return (
            <button
              key={star}
              type="button"
              disabled={readOnly}
              onClick={() => onChange?.(star)}
              onMouseEnter={() => !readOnly && setHovered(star)}
              onFocus={() => !readOnly && setHovered(star)}
              onBlur={() => setHovered(0)}
              aria-label={`${star} de 5 estrelas${LEGEND[star] ? ` — ${LEGEND[star]}` : ''}`}
              aria-pressed={star <= value}
              style={{
                background: 'none',
                border: 'none',
                padding: '0.15rem',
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
      {showLegend && (
        <span className="rating-legend" aria-hidden="true">
          {LEGEND[preview] ?? ''}
        </span>
      )}
    </div>
  );
}

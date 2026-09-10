import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, formatWeekdayLong, todayISO, weekRange } from '../../lib/dates';
import type { MenuEntry } from '../../types';

// RF03 Consulta de Cardápio / RF04 Consulta por Data.
// Pública — não exige login, espelha GET /menu (sem auth) da API.
export function CardapioPage() {
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { from, to, days } = weekRange(selectedDate);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .get<MenuEntry[]>(`/menu?from=${from}&to=${to}`, { auth: false })
      .then((data) => {
        if (!cancelled) setEntries(data);
      })
      .catch((err) => {
        if (!cancelled)
          setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o cardápio');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [from, to]);

  function entriesFor(date: string) {
    return {
      almoco: entries.find((e) => e.date === date && e.meal === 'almoco'),
      jantar: entries.find((e) => e.date === date && e.meal === 'jantar'),
    };
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1rem' }}>
      <header>
        <h1 style={{ fontSize: '1.4rem' }}>Cardápio da semana</h1>
        <p className="muted">Consulte o que será servido no almoço e no jantar.</p>
      </header>

      <div className="field" style={{ maxWidth: 220 }}>
        <label htmlFor="menu-date">Ver semana de</label>
        <input
          id="menu-date"
          type="date"
          className="input"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value || todayISO())}
        />
      </div>

      {loading && <p className="muted">Carregando cardápio…</p>}
      {error && <p className="error-text">{error}</p>}

      {!loading && !error && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {days.map((date) => {
            const { almoco, jantar } = entriesFor(date);
            const isToday = date === todayISO();
            return (
              <section
                key={date}
                className="panel"
                style={isToday ? { borderColor: 'var(--color-mustard)' } : undefined}
              >
                <h2 style={{ fontSize: '1rem', marginBottom: '0.5rem' }}>
                  {formatWeekdayLong(date)}{' '}
                  <span className="muted" style={{ textTransform: 'none' }}>
                    · {formatDatePtBr(date)}
                  </span>
                </h2>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <MealCell label="Almoço" entry={almoco} />
                  <MealCell label="Jantar" entry={jantar} />
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MealCell({ label, entry }: { label: string; entry?: MenuEntry }) {
  return (
    <div style={{ borderLeft: '2px solid var(--color-steel)', paddingLeft: '0.6rem' }}>
      <span className="badge badge-mustard">{label}</span>
      {entry ? (
        <div style={{ marginTop: '0.35rem' }}>
          <p style={{ fontWeight: 600 }}>{entry.main_dish}</p>
          {entry.sides && <p className="muted">{entry.sides}</p>}
          {entry.dessert && <p className="muted">Sobremesa: {entry.dessert}</p>}
        </div>
      ) : (
        <p className="muted" style={{ marginTop: '0.35rem' }}>
          Cardápio não divulgado
        </p>
      )}
    </div>
  );
}

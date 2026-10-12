import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, TriangleAlert, UtensilsCrossed, WifiOff } from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { MenuEntryDetails } from '../../components/MenuEntryDetails';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, formatWeekdayLong, toISO, todayISO, weekRange } from '../../lib/dates';
import { MEAL_LABELS, MEALS } from '../../lib/meals';
import {
  formatSavedAt,
  isMenuSettings,
  loadMenuSettingsCache,
  loadWeekCache,
  saveMenuSettingsCache,
  saveWeekCache,
} from '../../lib/menuCache';
import type { Meal, MenuEntry, MenuSettings } from '../../types';

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function dayNumber(iso: string) {
  return iso.slice(8, 10);
}

function weekdayShort(iso: string) {
  const [year, month, day] = iso.split('-').map(Number);
  return WEEKDAY_SHORT[new Date(year, (month ?? 1) - 1, day ?? 1).getDay()];
}

function shiftWeek(iso: string, weeks: number) {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, (month ?? 1) - 1, day ?? 1);
  date.setDate(date.getDate() + weeks * 7);
  return toISO(date);
}

// RF03 Consulta de Cardápio / RF04 Consulta por Data.
// Pública — não exige login, espelha GET /menu (sem auth) da API.
// Sem rede, mostra a última versão da semana guardada no aparelho
// (lib/menuCache.ts), avisando de quando ela é.
export function CardapioPage() {
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // quando o cardápio exibido veio do cache: hora em que foi guardado
  const [offlineSince, setOfflineSince] = useState<string | null>(null);
  // itens fixos, nutricionista e aviso (GET /menu/settings); null = sem info
  const [settings, setSettings] = useState<MenuSettings | null>(null);

  const { from, to, days } = weekRange(selectedDate);

  useEffect(() => {
    let cancelled = false;
    api
      .get<MenuSettings>('/menu/settings', { auth: false })
      .then((data) => {
        if (cancelled || !isMenuSettings(data)) return;
        setSettings(data);
        saveMenuSettingsCache(data);
      })
      .catch(() => {
        if (!cancelled) setSettings(loadMenuSettingsCache());
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .get<MenuEntry[]>(`/menu?from=${from}&to=${to}`, { auth: false })
      .then((data) => {
        if (cancelled) return;
        setEntries(data);
        setOfflineSince(null);
        saveWeekCache(from, data);
      })
      .catch((err) => {
        if (cancelled) return;
        const cached = loadWeekCache(from);
        if (cached) {
          setEntries(cached.entries);
          setOfflineSince(cached.savedAt);
          return;
        }
        setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o cardápio');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [from, to]);

  const today = todayISO();

  return (
    <div className="page">
      <header className="page-head">
        <h1>Cardápio da semana</h1>
        <p className="muted">
          Consulte o que será servido no café da manhã, no almoço e no jantar.
        </p>
      </header>

      {settings && (settings.notice || settings.nutritionist) && (
        <p className="menu-notice">
          {settings.notice}
          {settings.notice && settings.nutritionist && ' · '}
          {settings.nutritionist && `Nutricionista responsável: ${settings.nutritionist}`}
        </p>
      )}

      <div className="row row--between">
        <div className="row" style={{ gap: 'var(--space-1)' }}>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Semana anterior"
            onClick={() => setSelectedDate((d) => shiftWeek(d, -1))}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Próxima semana"
            onClick={() => setSelectedDate((d) => shiftWeek(d, 1))}
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="field" style={{ maxWidth: 190 }}>
          <label htmlFor="menu-date" className="visually-hidden">
            Ir para data
          </label>
          <input
            id="menu-date"
            type="date"
            className="input"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value || todayISO())}
          />
        </div>
      </div>

      <div className="day-pills" role="tablist" aria-label="Dias da semana">
        {days.map((date) => (
          <button
            key={date}
            type="button"
            role="tab"
            className={`day-pill${date === today ? ' day-pill--today' : ''}`}
            aria-current={date === selectedDate ? 'true' : undefined}
            onClick={() => setSelectedDate(date)}
          >
            <span>{weekdayShort(date)}</span>
            <strong>{dayNumber(date)}</strong>
          </button>
        ))}
      </div>

      {loading && (
        <div className="meal-grid" aria-busy="true">
          {MEALS.map((meal) => (
            <div key={meal} className="skeleton" style={{ height: 110 }} />
          ))}
        </div>
      )}

      {!loading && error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      {!loading && !error && offlineSince && (
        <p className="notice notice--info" role="status">
          <WifiOff size={18} />
          Sem conexão com o servidor. Mostrando o cardápio visto por último em{' '}
          {formatSavedAt(offlineSince)}.
        </p>
      )}

      {!loading && !error && (
        <section className="stack">
          <h2 style={{ fontSize: '1rem' }}>
            {formatWeekdayLong(selectedDate)}{' '}
            <span className="muted" style={{ textTransform: 'none' }}>
              · {formatDatePtBr(selectedDate)}
              {selectedDate === today ? ' · hoje' : ''}
            </span>
          </h2>

          <div className="meal-grid">
            {MEALS.map((meal) => (
              <MealCard
                key={meal}
                meal={meal}
                entry={entries.find((e) => e.date === selectedDate && e.meal === meal)}
                fixedItems={settings?.fixedItems}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function MealCard({
  meal,
  entry,
  fixedItems,
}: {
  meal: Meal;
  entry?: MenuEntry;
  fixedItems?: string[];
}) {
  return (
    <div className={`meal-card meal-card--${meal}`}>
      <div className="meal-card__head">
        <MealIcon meal={meal} />
        {MEAL_LABELS[meal]}
      </div>
      {entry ? (
        <MenuEntryDetails entry={entry} fixedItems={fixedItems} />
      ) : (
        <p className="muted row" style={{ gap: '0.4rem' }}>
          <UtensilsCrossed size={15} /> Cardápio não divulgado
        </p>
      )}
    </div>
  );
}

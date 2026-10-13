import { useEffect, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Info,
  Rows3,
  TriangleAlert,
  UtensilsCrossed,
  WifiOff,
} from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { MenuEntryDetails } from '../../components/MenuEntryDetails';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, formatWeekdayLong, toISO, todayISO, weekRange } from '../../lib/dates';
import { MEAL_LABELS, MEAL_SHORT_LABELS, MEALS } from '../../lib/meals';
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
const MONTH_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

type View = 'dia' | 'semana';

function dayNumber(iso: string) {
  return iso.slice(8, 10);
}

function monthIndex(iso: string) {
  return Number(iso.slice(5, 7)) - 1;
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

// "13 a 19 de out" / "29 de set a 5 de out" (quando a semana cruza o mês)
function formatRange(from: string, to: string) {
  const fromDay = Number(dayNumber(from));
  const toDay = Number(dayNumber(to));
  const fromMonth = MONTH_SHORT[monthIndex(from)];
  const toMonth = MONTH_SHORT[monthIndex(to)];
  return fromMonth === toMonth
    ? `${fromDay} a ${toDay} de ${toMonth}`
    : `${fromDay} de ${fromMonth} a ${toDay} de ${toMonth}`;
}

// RF03 Consulta de Cardápio / RF04 Consulta por Data.
// Pública — não exige login, espelha GET /menu (sem auth) da API.
// Sem rede, mostra a última versão da semana guardada no aparelho
// (lib/menuCache.ts), avisando de quando ela é. Duas formas de ver: o dia
// escolhido (3 cartões, no formato do quadro do RU) ou a semana inteira
// (7 dias × 3 refeições, só o essencial de cada uma).
export function CardapioPage() {
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [view, setView] = useState<View>('dia');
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
  const year = selectedDate.slice(0, 4);

  // refeições divulgadas por dia (pontinhos no seletor de dia)
  const publishedByDay = new Map<string, Set<Meal>>();
  for (const entry of entries) {
    const set = publishedByDay.get(entry.date) ?? new Set<Meal>();
    set.add(entry.meal);
    publishedByDay.set(entry.date, set);
  }

  function entryFor(date: string, meal: Meal) {
    return entries.find((e) => e.date === date && e.meal === meal);
  }

  return (
    <div className="page page--wide">
      <header className="page-head">
        <div className="page-head__text">
          <span className="eyebrow eyebrow--blue">
            Restaurante Universitário · Campus Araranguá
          </span>
          <h1>Cardápio da semana</h1>
          <p className="lead">
            O que será servido no café da manhã, no almoço e no jantar — o RU abre todos os dias,
            inclusive fins de semana e feriados.
          </p>
        </div>
      </header>

      {settings && (settings.notice || settings.nutritionist) && (
        <p className="menu-notice">
          <Info size={15} aria-hidden="true" />
          {settings.notice}
          {settings.notice && settings.nutritionist && ' · '}
          {settings.nutritionist && `Nutricionista responsável: ${settings.nutritionist}`}
        </p>
      )}

      <div className="week-nav">
        <div className="toolbar__group">
          <button
            type="button"
            className="btn btn-sm btn-icon btn-secondary"
            aria-label="Semana anterior"
            onClick={() => setSelectedDate((d) => shiftWeek(d, -1))}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => setSelectedDate(today)}
            disabled={selectedDate === today}
          >
            Hoje
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon btn-secondary"
            aria-label="Próxima semana"
            onClick={() => setSelectedDate((d) => shiftWeek(d, 1))}
          >
            <ChevronRight size={16} />
          </button>
          <div className="week-nav__range">
            <strong>{formatRange(from, to)}</strong>
            <span>Semana · {year}</span>
          </div>
        </div>

        <div className="toolbar__group">
          <div className="field week-nav__date">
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
          <div
            className="segmented segmented--compact"
            role="group"
            aria-label="Modo de visualização"
          >
            <button type="button" aria-pressed={view === 'dia'} onClick={() => setView('dia')}>
              <CalendarDays size={15} aria-hidden="true" /> Dia
            </button>
            <button
              type="button"
              aria-pressed={view === 'semana'}
              onClick={() => setView('semana')}
            >
              <Rows3 size={15} aria-hidden="true" /> Semana
            </button>
          </div>
        </div>
      </div>

      {view === 'dia' && (
        <div className="day-pills" role="tablist" aria-label="Dias da semana">
          {days.map((date) => {
            const published = publishedByDay.get(date);
            const count = published?.size ?? 0;
            return (
              <button
                key={date}
                type="button"
                role="tab"
                className={`day-pill${date === today ? ' day-pill--today' : ''}`}
                aria-current={date === selectedDate ? 'true' : undefined}
                aria-selected={date === selectedDate}
                onClick={() => setSelectedDate(date)}
              >
                <span>{weekdayShort(date)}</span>
                <strong>{dayNumber(date)}</strong>
                <span className="day-pill__dots" aria-hidden="true">
                  {MEALS.map((meal) => (
                    <i key={meal} className={published?.has(meal) ? 'is-on' : undefined} />
                  ))}
                </span>
                <span className="visually-hidden">
                  {count === 0
                    ? 'sem cardápio divulgado'
                    : `${count} de ${MEALS.length} refeições divulgadas`}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {loading && (
        <div className="meal-grid" aria-busy="true">
          {MEALS.map((meal) => (
            <div key={meal} className="skeleton" style={{ height: 160 }} />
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

      {!loading && !error && view === 'dia' && (
        <section className="stack" aria-label="Cardápio do dia">
          <div className="day-head">
            <h2>
              {formatWeekdayLong(selectedDate)}{' '}
              <span className="muted">
                · {formatDatePtBr(selectedDate)}
                {selectedDate === today ? ' · hoje' : ''}
              </span>
            </h2>
          </div>

          <div className="meal-grid">
            {MEALS.map((meal) => (
              <MealCard
                key={meal}
                meal={meal}
                entry={entryFor(selectedDate, meal)}
                fixedItems={settings?.fixedItems}
              />
            ))}
          </div>
        </section>
      )}

      {!loading && !error && view === 'semana' && (
        <section className="stack" aria-label="Cardápio da semana inteira">
          <div className="day-head">
            <h2>
              Semana inteira{' '}
              <span className="muted">· toque numa refeição para ver o quadro completo</span>
            </h2>
            <div className="meal-legend" aria-hidden="true">
              {MEALS.map((meal) => (
                <span key={meal} className={`meal-tone--${meal}`}>
                  <MealIcon meal={meal} size={13} />
                  {MEAL_SHORT_LABELS[meal]}
                </span>
              ))}
            </div>
          </div>

          <div className="week-table">
            {days.map((date) => (
              <div key={date} className={`week-row${date === today ? ' week-row--today' : ''}`}>
                <div className="week-row__day">
                  <span>
                    {formatWeekdayLong(date)}{' '}
                    <span className="muted">· {formatDatePtBr(date)}</span>
                  </span>
                  {date === today && <span className="badge badge-mustard badge--solid">Hoje</span>}
                </div>
                <div className="week-row__meals">
                  {MEALS.map((meal) => {
                    const entry = entryFor(date, meal);
                    return (
                      <button
                        key={meal}
                        type="button"
                        className={`week-cell week-cell--${meal}`}
                        onClick={() => {
                          setSelectedDate(date);
                          setView('dia');
                        }}
                      >
                        <span className="week-cell__meal">
                          <MealIcon meal={meal} size={13} />
                          {MEAL_LABELS[meal]}
                        </span>
                        {entry ? (
                          <>
                            <span className="week-cell__dish">{entry.main_dish}</span>
                            {(entry.garnish || entry.dessert) && (
                              <span className="week-cell__extra">
                                {[entry.garnish, entry.dessert].filter(Boolean).join(' · ')}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="week-cell__empty">Não divulgado</span>
                        )}
                        <span className="visually-hidden">
                          {' '}
                          — ver o quadro completo de {formatDatePtBr(date)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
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
  // lista padrão de "Configurações"; a refeição pode trazer a sua (fixed_items)
  fixedItems?: string[];
}) {
  return (
    <article className={`meal-card meal-card--${meal}`}>
      <div className="meal-card__head">
        <span className="meal-card__icon" aria-hidden="true">
          <MealIcon meal={meal} size={15} />
        </span>
        <span className="meal-card__label">{MEAL_LABELS[meal]}</span>
      </div>
      <div className="meal-card__body">
        {entry ? (
          <MenuEntryDetails entry={entry} fixedItems={entry.fixed_items ?? fixedItems} />
        ) : (
          <p className="meal-card__empty">
            <UtensilsCrossed size={15} aria-hidden="true" /> Cardápio não divulgado
          </p>
        )}
      </div>
    </article>
  );
}

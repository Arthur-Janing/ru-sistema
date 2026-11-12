import { useEffect, useRef, useState, type ReactNode } from 'react';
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
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useScrollEdges } from '../../hooks/useScrollEdges';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, formatWeekdayLong, toISO, todayISO, weekRange } from '../../lib/dates';
import { MEAL_LABELS, MEAL_SHORT_LABELS, MEALS } from '../../lib/meals';
import { dishFlagChips, garnishFlagChips, type FlagChip } from '../../lib/menuFlags';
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
// (o quadro em colunas, como o PDF que o RU divulga — ver WeekBoard).
export function CardapioPage() {
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [view, setView] = useState<View>('dia');
  // refeição mostrada no quadro da semana (o PDF do RU é o do almoço/jantar)
  const [weekMeal, setWeekMeal] = useState<Meal>('almoco');
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // quando o cardápio exibido veio do cache: hora em que foi guardado
  const [offlineSince, setOfflineSince] = useState<string | null>(null);
  // itens fixos, nutricionista e aviso (GET /menu/settings); null = sem info
  const [settings, setSettings] = useState<MenuSettings | null>(null);

  // no celular a semana é uma lista de dias (WeekList); o quadro em tabela
  // (WeekBoard) fica para telas largas — mesmo corte da navegação (720px)
  const isNarrow = useMediaQuery('(max-width: 719px)');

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

  function openDay(date: string) {
    setSelectedDate(date);
    setView('dia');
  }

  const weekMealSwitch = (
    <div
      className={isNarrow ? 'segmented' : 'segmented segmented--compact'}
      role="group"
      aria-label="Refeição exibida no quadro da semana"
    >
      {MEALS.map((meal) => (
        <button
          key={meal}
          type="button"
          aria-pressed={weekMeal === meal}
          onClick={() => setWeekMeal(meal)}
        >
          <MealIcon meal={meal} size={14} />
          {MEAL_SHORT_LABELS[meal]}
        </button>
      ))}
    </div>
  );

  return (
    <div className="page page--wide page--menu">
      <header className="page-head">
        <div className="page-head__text">
          <span className="eyebrow eyebrow--blue">
            Restaurante Universitário · Campus Araranguá
          </span>
          <h1>Cardápio da semana</h1>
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
              <span className="muted">
                · toque num dia para ver {isNarrow ? 'todas as refeições' : 'o quadro completo'}
              </span>
            </h2>
            {!isNarrow && weekMealSwitch}
          </div>

          {/* no celular o seletor de refeição acompanha a rolagem da lista */}
          {isNarrow && <div className="week-list__switch">{weekMealSwitch}</div>}

          {isNarrow ? (
            <WeekList
              meal={weekMeal}
              days={days}
              today={today}
              entryFor={entryFor}
              fixedItems={settings?.fixedItems}
              onOpenDay={openDay}
            />
          ) : (
            <WeekBoard
              meal={weekMeal}
              days={days}
              today={today}
              entryFor={entryFor}
              fixedItems={settings?.fixedItems}
              onOpenDay={openDay}
            />
          )}
        </section>
      )}
    </div>
  );
}

// "02/11" — o cabeçalho de coluna do quadro impresso
function dayMonth(iso: string) {
  return `${dayNumber(iso)}/${iso.slice(5, 7)}`;
}

function FlagLines({ chips }: { chips: FlagChip[] }) {
  if (chips.length === 0) return null;
  return (
    <ul className="week-board__flags" aria-label="Declaração de lácteos, glúten e origem animal">
      {chips.map((c) => (
        <li key={c.key} className={c.contains ? 'is-contains' : undefined}>
          {c.label}
        </li>
      ))}
    </ul>
  );
}

interface BoardRow {
  key: string;
  label: string;
  // conteúdo da célula; null = nada a mostrar nesse dia
  render: (entry: MenuEntry) => ReactNode | null;
}

// RF03/RF04 — a semana no mesmo formato do quadro que o RU divulga em PDF:
// os dias nas colunas (segunda a domingo) e as seções do quadro nas linhas
// (Fixo, Carne, Guarnição, Saladas, Sobremesa), uma refeição por vez.
// Linha sem nada a semana toda (ex.: acompanhamentos) não aparece. No
// celular quem aparece é o WeekList (abaixo); em tela larga mas estreita para
// os sete dias, a tabela rola para o lado com a coluna das seções fixa.
function WeekBoard({ meal, days, today, entryFor, fixedItems, onOpenDay }: WeekViewProps) {
  const entries = days.map((date) => entryFor(date, meal));

  const rows: BoardRow[] = [
    {
      key: 'fixo',
      label: 'Fixo',
      render: (e) => {
        const items = e.fixed_items ?? fixedItems ?? [];
        if (items.length === 0) return null;
        return (
          <ul className="week-board__list">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        );
      },
    },
    {
      key: 'carne',
      label: meal === 'cafe' ? 'Prato principal' : 'Carne',
      render: (e) => (
        <>
          <p className="week-board__dish">{e.main_dish}</p>
          <FlagLines chips={dishFlagChips(e.item_flags?.main_dish)} />
        </>
      ),
    },
    {
      key: 'guarnicao',
      label: 'Guarnição',
      render: (e) =>
        e.garnish ? (
          <>
            <p className="week-board__dish">{e.garnish}</p>
            <FlagLines chips={garnishFlagChips(e.item_flags?.garnish)} />
          </>
        ) : null,
    },
    {
      key: 'saladas',
      label: 'Saladas',
      render: (e) => (e.salads ? <p>{e.salads}</p> : null),
    },
    {
      key: 'acompanhamentos',
      label: 'Acompanhamentos',
      render: (e) => (e.sides ? <p>{e.sides}</p> : null),
    },
    {
      key: 'sobremesa',
      label: 'Sobremesa',
      render: (e) => (e.dessert ? <p>{e.dessert}</p> : null),
    },
  ];

  // a linha do prato principal sempre aparece (é onde fica "Não divulgado")
  const visibleRows = rows.filter(
    (row) => row.key === 'carne' || entries.some((e) => e && row.render(e) !== null)
  );

  // no celular o quadro rola para o lado: a borda direita esmaece enquanto
  // houver dias fora da tela
  const wrapRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(wrapRef, meal);

  return (
    <div
      ref={wrapRef}
      className={`week-board-wrap meal-tone-scope--${meal}`}
      data-more-end={edges.end || undefined}
    >
      <table className="week-board">
        <caption className="visually-hidden">
          {MEAL_LABELS[meal]} de {formatDatePtBr(days[0])} a {formatDatePtBr(days[days.length - 1])}
        </caption>
        <thead>
          <tr>
            <th scope="col" className="week-board__corner">
              <span>
                <MealIcon meal={meal} size={14} />
                {MEAL_SHORT_LABELS[meal]}
              </span>
            </th>
            {days.map((date) => (
              <th
                key={date}
                scope="col"
                className={date === today ? 'is-today' : undefined}
                aria-current={date === today ? 'date' : undefined}
              >
                <button type="button" className="week-board__day" onClick={() => onOpenDay(date)}>
                  <span>{formatWeekdayLong(date)}</span>
                  <strong>{dayMonth(date)}</strong>
                  {date === today && <span className="week-board__today">Hoje</span>}
                  <span className="visually-hidden"> — ver o quadro completo do dia</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row) => (
            <tr key={row.key} className={`week-board__row--${row.key}`}>
              <th scope="row">{row.label}</th>
              {days.map((date, i) => {
                const e = entries[i];
                const todayClass = date === today ? 'is-today' : undefined;
                if (!e) {
                  return (
                    <td key={date} className={todayClass}>
                      {row.key === 'carne' && (
                        <span className="week-board__empty">Não divulgado</span>
                      )}
                    </td>
                  );
                }
                return (
                  <td key={date} className={todayClass}>
                    {row.render(e)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface WeekViewProps {
  meal: Meal;
  days: string[];
  today: string;
  entryFor: (date: string, meal: Meal) => MenuEntry | undefined;
  fixedItems?: string[];
  onOpenDay: (date: string) => void;
}

// "Lácteos: sim · Glúten: não" numa linha só, com o "sim" em destaque
function FlagInline({ chips }: { chips: FlagChip[] }) {
  if (chips.length === 0) return null;
  return (
    <ul className="week-list__flags" aria-label="Declaração de lácteos, glúten e origem animal">
      {chips.map((c) => (
        <li key={c.key} className={c.contains ? 'is-contains' : undefined}>
          {c.label}
        </li>
      ))}
    </ul>
  );
}

// RF03/RF04, RNF Usabilidade — a semana no celular: um cartão por dia, um
// abaixo do outro, com a refeição escolhida inteira (prato, guarnição,
// saladas, sobremesa e as declarações de lácteos/glúten). A tabela do
// WeekBoard mostrava dois dias por vez e pedia rolar para o lado e para
// baixo ao mesmo tempo. Os itens fixos, iguais a semana toda, aparecem uma
// vez no topo; só entram no cartão do dia que tiver uma lista diferente.
function WeekList({ meal, days, today, entryFor, fixedItems, onOpenDay }: WeekViewProps) {
  const entries = days.map((date) => entryFor(date, meal));
  const fixedOf = (e: MenuEntry) => (e.fixed_items ?? fixedItems ?? []).join(' · ');
  const published = entries.filter((e): e is MenuEntry => e !== undefined);
  const fixedLists = new Set(published.map(fixedOf));
  // uma lista só na semana: vai para o topo; listas diferentes: em cada dia
  const commonFixed = fixedLists.size === 1 ? [...fixedLists][0] : null;

  return (
    <div className={`week-list meal-tone-scope--${meal}`}>
      {commonFixed && (
        <p className="week-list__fixed">
          <span className="menu-block__label">Fixo · todos os dias</span>
          {commonFixed}
        </p>
      )}

      <ol className="week-list__days">
        {days.map((date, i) => {
          const e = entries[i];
          const isToday = date === today;
          const dayFixed = e && commonFixed === null ? fixedOf(e) : '';
          return (
            <li
              key={date}
              className={`week-list__day${isToday ? ' is-today' : ''}`}
              aria-current={isToday ? 'date' : undefined}
            >
              <div className="week-list__date" aria-hidden="true">
                <span>{weekdayShort(date)}</span>
                <strong>{dayNumber(date)}</strong>
                {isToday && <span className="week-board__today">Hoje</span>}
              </div>

              <div className="week-list__body">
                {/* o botão cobre o cartão inteiro (::after): tocar em
                    qualquer ponto abre o dia */}
                <button type="button" className="week-list__open" onClick={() => onOpenDay(date)}>
                  <span className="visually-hidden">
                    {formatWeekdayLong(date)}, {dayMonth(date)}
                    {isToday ? ' (hoje)' : ''}:{' '}
                  </span>
                  {e ? (
                    <span className="week-list__dish">{e.main_dish}</span>
                  ) : (
                    <span className="week-list__empty">Não divulgado</span>
                  )}
                  <span className="visually-hidden"> — ver todas as refeições do dia</span>
                </button>

                {e && (
                  <>
                    <FlagInline chips={dishFlagChips(e.item_flags?.main_dish)} />
                    <dl className="week-list__rest">
                      {e.garnish && (
                        <div>
                          <dt>Guarnição</dt>
                          <dd>
                            {e.garnish}
                            <FlagInline chips={garnishFlagChips(e.item_flags?.garnish)} />
                          </dd>
                        </div>
                      )}
                      {e.salads && (
                        <div>
                          <dt>Saladas</dt>
                          <dd>{e.salads}</dd>
                        </div>
                      )}
                      {e.sides && (
                        <div>
                          <dt>Acompanhamentos</dt>
                          <dd>{e.sides}</dd>
                        </div>
                      )}
                      {e.dessert && (
                        <div>
                          <dt>Sobremesa</dt>
                          <dd>{e.dessert}</dd>
                        </div>
                      )}
                      {dayFixed && (
                        <div>
                          <dt>Fixo</dt>
                          <dd>{dayFixed}</dd>
                        </div>
                      )}
                    </dl>
                  </>
                )}
              </div>

              <ChevronRight className="week-list__chevron" size={18} aria-hidden="true" />
            </li>
          );
        })}
      </ol>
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

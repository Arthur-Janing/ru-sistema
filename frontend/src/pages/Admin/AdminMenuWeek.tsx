import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Save, TriangleAlert } from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { Switch } from '../../components/Switch';
import { api, ApiError } from '../../lib/api';
import { activeNamesByUse } from '../../lib/dishes';
import { formatDatePtBr, formatWeekdayLong, todayISO, weekRange } from '../../lib/dates';
import { addDays } from '../../lib/evaluation';
import { MEAL_LABELS, MEALS } from '../../lib/meals';
import { parseFixedItemsText } from '../../lib/fixedItems';
import { isMenuSettings } from '../../lib/menuCache';
import { buildItemFlags, EMPTY_DISH_FLAGS, EMPTY_GARNISH_FLAGS } from '../../lib/menuFlags';
import type { Dish, DishFlags, GarnishFlags, Meal, MenuEntry, MenuSettings } from '../../types';
import { FlagFields } from './AdminMenuManager';
import { DishPicker } from './DishPicker';
import { FixedItemsField } from './FixedItemsField';

interface Draft {
  mainDish: string;
  mainFlags: DishFlags;
  garnish: string;
  garnishFlags: GarnishFlags;
  salads: string;
  dessert: string;
  // itens fixos só desta refeição, um por linha; null = lista padrão
  fixedItems: string | null;
}

// chave `${date}|${meal}` -> campos digitados
type DraftMap = Record<string, Draft>;

const EMPTY: Draft = {
  mainDish: '',
  mainFlags: EMPTY_DISH_FLAGS,
  garnish: '',
  garnishFlags: EMPTY_GARNISH_FLAGS,
  salads: '',
  dessert: '',
  fixedItems: null,
};

function keyOf(date: string, meal: Meal) {
  return `${date}|${meal}`;
}

function draftOf(entry: MenuEntry | undefined): Draft {
  if (!entry) return { ...EMPTY };
  return {
    mainDish: entry.main_dish,
    mainFlags: { ...EMPTY_DISH_FLAGS, ...entry.item_flags?.main_dish },
    garnish: entry.garnish ?? '',
    garnishFlags: { ...EMPTY_GARNISH_FLAGS, ...entry.item_flags?.garnish },
    salads: entry.salads ?? '',
    dessert: entry.dessert ?? '',
    fixedItems: entry.fixed_items ? entry.fixed_items.join('\n') : null,
  };
}

function draftsFromEntries(days: string[], entries: MenuEntry[]): DraftMap {
  const map: DraftMap = {};
  for (const date of days) {
    for (const meal of MEALS) {
      map[keyOf(date, meal)] = draftOf(entries.find((e) => e.date === date && e.meal === meal));
    }
  }
  return map;
}

function sameFlags(a: DishFlags | GarnishFlags, b: DishFlags | GarnishFlags) {
  const left = a as unknown as Record<string, boolean>;
  const right = b as unknown as Record<string, boolean>;
  return Object.keys(left).every((k) => left[k] === right[k]);
}

function sameFixedItems(a: string | null, b: string | null) {
  if (a === null || b === null) return a === b;
  return parseFixedItemsText(a).join('\n') === parseFixedItemsText(b).join('\n');
}

function sameDraft(a: Draft, b: Draft) {
  return (
    a.mainDish.trim() === b.mainDish.trim() &&
    a.garnish.trim() === b.garnish.trim() &&
    a.salads.trim() === b.salads.trim() &&
    a.dessert.trim() === b.dessert.trim() &&
    sameFlags(a.mainFlags, b.mainFlags) &&
    (a.garnish.trim() === '' || sameFlags(a.garnishFlags, b.garnishFlags)) &&
    sameFixedItems(a.fixedItems, b.fixedItems)
  );
}

// "Jantar igual ao almoço" por dia (`date` -> ligado?). No RU o jantar costuma
// repetir o almoço, então começa ligado — menos no dia que já tem um jantar
// cadastrado diferente do almoço, para não esconder (nem sobrescrever) esse
// jantar sem o admin ver.
type MirrorMap = Record<string, boolean>;

function mirrorFromDrafts(days: string[], map: DraftMap): MirrorMap {
  return Object.fromEntries(
    days.map((date) => {
      const dinner = map[keyOf(date, 'jantar')] ?? EMPTY;
      const lunch = map[keyOf(date, 'almoco')] ?? EMPTY;
      return [date, dinner.mainDish.trim() === '' || sameDraft(dinner, lunch)];
    })
  );
}

interface Props {
  // avisa o pai (lista "Próximos dias cadastrados") que o cardápio mudou
  onSaved?: () => void;
  // catálogo de pratos (useDishes no pai): listas de escolha de cada campo
  dishes?: Dish[];
}

// RF01/RF02 — cadastro da semana inteira de uma vez (7 dias × 3 refeições),
// em vez de 21 formulários separados: prato principal, guarnição, saladas e
// sobremesa, com sim/não de lácteos, glúten e origem animal, e os itens fixos
// ajustados só naquela refeição quando precisar. Manda só o que
// mudou para POST /menu/bulk (upsert por data+refeição), preservando os
// "outros acompanhamentos" e a informação nutricional já cadastrados de cada
// refeição — esses continuam sendo editados uma refeição por vez.
export function AdminMenuWeek({ onSaved, dishes = [] }: Props) {
  const [anchor, setAnchor] = useState(todayISO());
  const { from, to, days } = weekRange(anchor);
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  const [draft, setDraft] = useState<DraftMap>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  // por dia: jantar igual ao almoço esconde a linha do jantar e grava a cópia do almoço
  const [mirror, setMirror] = useState<MirrorMap>({});
  // lista padrão de itens fixos ("Configurações"), que já vem marcada
  const [defaultFixedItems, setDefaultFixedItems] = useState<string[]>([]);
  const fixedCatalog = activeNamesByUse(dishes, 'fixo');

  useEffect(() => {
    let cancelled = false;
    api
      .get<MenuSettings>('/menu/settings')
      .then((data) => {
        if (!cancelled && isMenuSettings(data)) setDefaultFixedItems(data.fixedItems);
      })
      .catch(() => {
        // sem a lista padrão o campo começa vazio — o admin digita a lista
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSuccess(null);

    api
      .get<MenuEntry[]>(`/menu?from=${from}&to=${to}`)
      .then((data) => {
        if (cancelled) return;
        const weekDays = weekRange(from).days;
        const loadedDrafts = draftsFromEntries(weekDays, data);
        setEntries(data);
        setDraft(loadedDrafts);
        setMirror(mirrorFromDrafts(weekDays, loadedDrafts));
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o cardápio');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [from, to]);

  // o que está no servidor, no mesmo formato do rascunho, para saber o que mudou
  // (barato: 21 objetos por render — sem useMemo, que o React Compiler não
  // conseguia preservar junto com o rascunho efetivo abaixo)
  const loaded = draftsFromEntries(weekRange(from).days, entries);

  // nos dias com "jantar igual ao almoço", o rascunho do jantar é o do almoço
  const effectiveDraft: DraftMap = {
    ...draft,
    ...Object.fromEntries(
      days
        .filter((date) => mirror[date] ?? true)
        .map((date) => [keyOf(date, 'jantar'), draft[keyOf(date, 'almoco')] ?? EMPTY])
    ),
  };

  const changed = Object.entries(effectiveDraft).filter(
    ([k, d]) => !sameDraft(d, loaded[k] ?? EMPTY)
  );
  const toSave = changed.filter(([, d]) => d.mainDish.trim() !== '');
  const emptied = changed.filter(([, d]) => d.mainDish.trim() === '');

  function update(k: string, patch: Partial<Draft>) {
    setSuccess(null);
    setDraft((current) => ({ ...current, [k]: { ...(current[k] ?? EMPTY), ...patch } }));
  }

  async function save() {
    if (toSave.length === 0) return;
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const payload = toSave.map(([k, d]) => {
        const [date, meal] = k.split('|') as [string, Meal];
        const existing = entries.find((e) => e.date === date && e.meal === meal);
        return {
          date,
          meal,
          mainDish: d.mainDish.trim(),
          garnish: d.garnish.trim() || undefined,
          salads: d.salads.trim() || undefined,
          dessert: d.dessert.trim() || undefined,
          sides: existing?.sides ?? undefined,
          itemFlags: buildItemFlags(d.mainFlags, d.garnish, d.garnishFlags),
          fixedItems: d.fixedItems === null ? undefined : parseFixedItemsText(d.fixedItems),
          nutritionInfo: existing?.nutrition_info ?? undefined,
        };
      });

      const saved = await api.post<MenuEntry[]>('/menu/bulk', { entries: payload });

      setEntries((current) => {
        const map = new Map(current.map((e) => [keyOf(e.date, e.meal), e]));
        for (const e of saved) map.set(keyOf(e.date, e.meal), e);
        return [...map.values()];
      });
      setSuccess(`${saved.length} ${saved.length === 1 ? 'refeição salva' : 'refeições salvas'}.`);
      onSaved?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a semana.');
    } finally {
      setSaving(false);
    }
  }

  // Cardápio do RU se repete muito: traz a semana anterior para as refeições
  // ainda vazias, sem sobrescrever o que já foi digitado ou cadastrado.
  async function copyPreviousWeek() {
    setCopying(true);
    setError(null);
    setSuccess(null);

    try {
      const previous = weekRange(addDays(from, -7));
      const data = await api.get<MenuEntry[]>(`/menu?from=${previous.from}&to=${previous.to}`);

      if (data.length === 0) {
        setError('A semana anterior não tem cardápio cadastrado.');
        return;
      }

      const next = { ...draft };
      let filled = 0;
      for (const e of data) {
        const index = previous.days.indexOf(e.date);
        if (index < 0) continue;
        const target = keyOf(days[index], e.meal);
        if ((next[target] ?? EMPTY).mainDish.trim() === '') {
          next[target] = draftOf(e);
          filled += 1;
        }
      }

      setDraft(next);
      // dia que veio com jantar diferente do almoço aparece com o jantar à mostra
      setMirror((current) => {
        const fromCopy = mirrorFromDrafts(days, next);
        return Object.fromEntries(
          days.map((date) => [date, (current[date] ?? true) && fromCopy[date]])
        );
      });
      setSuccess(
        filled > 0
          ? `${filled} ${filled === 1 ? 'refeição preenchida' : 'refeições preenchidas'} com a semana anterior. Revise e salve.`
          : 'Todas as refeições desta semana já estavam preenchidas.'
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar a semana anterior.'
      );
    } finally {
      setCopying(false);
    }
  }

  const today = todayISO();

  return (
    <div className="stack">
      <div className="row row--between row--wrap">
        <div className="row row--wrap" style={{ gap: 'var(--space-1)' }}>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Semana anterior"
            onClick={() => setAnchor((a) => addDays(a, -7))}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Próxima semana"
            onClick={() => setAnchor((a) => addDays(a, 7))}
          >
            <ChevronRight size={16} />
          </button>
          <strong style={{ marginLeft: 'var(--space-2)' }}>
            {formatDatePtBr(from)} a {formatDatePtBr(to)}
          </strong>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={copyPreviousWeek}
          disabled={copying || loading}
        >
          <Copy size={16} /> {copying ? 'Copiando…' : 'Copiar semana anterior'}
        </button>
      </div>

      {/* liga/desliga de uma vez em todos os dias; fica ligado só com todos ligados */}
      <Switch
        id="week-mirror-all"
        label="Jantar igual ao almoço na semana toda"
        checked={days.every((date) => mirror[date] ?? true)}
        disabled={loading}
        onChange={(e) => {
          setSuccess(null);
          setMirror(Object.fromEntries(days.map((date) => [date, e.target.checked])));
        }}
      />

      <p className="muted">
        Escolha o prato de cada refeição na lista — as marcações de lácteos, glúten e origem animal
        vêm do catálogo (aba “Pratos”) e podem ser ajustadas aqui. Prato que não está na lista pode
        ser digitado: ele entra no catálogo ao salvar. Guarnição, saladas e sobremesa são opcionais.
        “Jantar igual ao almoço” grava o jantar como cópia do almoço — o interruptor de cima vale
        para a semana toda e o de cada dia só para aquele dia; desligue no dia em que o jantar for
        diferente. Só o que você alterar é enviado. Ao escolher o prato, os itens fixos aparecem já
        marcados com a lista de “Configurações” — abra pela seta para desmarcar ou acrescentar
        quando a refeição for diferente; a informação nutricional fica em “Uma refeição”.
      </p>

      {loading ? (
        <div className="stack--tight" aria-busy="true">
          <div className="skeleton" style={{ height: 120 }} />
          <div className="skeleton" style={{ height: 120 }} />
        </div>
      ) : (
        <div className="week-editor">
          {days.map((date) => {
            const dinnerSameAsLunch = mirror[date] ?? true;
            return (
              <section
                key={date}
                className={`panel week-day${date === today ? ' week-day--today' : ''}`}
                aria-labelledby={`week-day-${date}`}
              >
                <div className="week-day__head">
                  <h3 id={`week-day-${date}`} className="week-day__title">
                    {formatWeekdayLong(date)}{' '}
                    <span className="muted" style={{ textTransform: 'none' }}>
                      · {formatDatePtBr(date)}
                      {date === today ? ' · hoje' : ''}
                    </span>
                  </h3>
                  <Switch
                    id={`week-mirror-${date}`}
                    compact
                    label="Jantar igual ao almoço"
                    aria-label={`Jantar igual ao almoço — ${formatDatePtBr(date)}`}
                    checked={dinnerSameAsLunch}
                    onChange={(e) => {
                      setSuccess(null);
                      setMirror((current) => ({ ...current, [date]: e.target.checked }));
                    }}
                  />
                </div>
                <div className="week-day__meals">
                  {MEALS.filter((meal) => !(dinnerSameAsLunch && meal === 'jantar')).map((meal) => {
                    const k = keyOf(date, meal);
                    const d = draft[k] ?? EMPTY;
                    const label = `${MEAL_LABELS[meal]} de ${formatDatePtBr(date)}`;
                    const idPrefix = `week-${date}-${meal}`;
                    return (
                      <div key={meal} className="week-meal">
                        <span className={`week-meal__name meal-tone--${meal}`}>
                          <MealIcon meal={meal} size={16} />
                          {MEAL_LABELS[meal]}
                        </span>
                        <div className="week-meal__cell">
                          <DishPicker
                            category="carne"
                            dishes={dishes}
                            aria-label={`Prato principal — ${label}`}
                            placeholder="Prato principal"
                            value={d.mainDish}
                            onChange={(mainDish) => update(k, { mainDish })}
                            onPick={(dish) =>
                              update(k, {
                                mainDish: dish.name,
                                mainFlags: { lactose: dish.lactose, gluten: dish.gluten },
                              })
                            }
                          />
                          {d.mainDish.trim() !== '' && (
                            <FlagFields
                              idPrefix={`${idPrefix}-main`}
                              flags={d.mainFlags}
                              onChange={(flags) => update(k, { mainFlags: flags as DishFlags })}
                            />
                          )}
                        </div>
                        <div className="week-meal__cell">
                          <DishPicker
                            category="guarnicao"
                            dishes={dishes}
                            aria-label={`Guarnição — ${label}`}
                            placeholder="Guarnição"
                            value={d.garnish}
                            onChange={(garnish) => update(k, { garnish })}
                            onPick={(dish) =>
                              update(k, {
                                garnish: dish.name,
                                garnishFlags: {
                                  lactose: dish.lactose,
                                  gluten: dish.gluten,
                                  animal_origin: dish.animal_origin,
                                },
                              })
                            }
                          />
                          {d.garnish.trim() !== '' && (
                            <FlagFields
                              idPrefix={`${idPrefix}-garnish`}
                              flags={d.garnishFlags}
                              withAnimalOrigin
                              onChange={(flags) =>
                                update(k, { garnishFlags: flags as GarnishFlags })
                              }
                            />
                          )}
                        </div>
                        <DishPicker
                          category="salada"
                          dishes={dishes}
                          aria-label={`Saladas — ${label}`}
                          placeholder="Saladas"
                          value={d.salads}
                          onChange={(salads) => update(k, { salads })}
                        />
                        <DishPicker
                          category="sobremesa"
                          dishes={dishes}
                          aria-label={`Sobremesa — ${label}`}
                          placeholder="Sobremesa"
                          value={d.dessert}
                          onChange={(dessert) => update(k, { dessert })}
                        />
                        {d.mainDish.trim() !== '' && (
                          <FixedItemsField
                            id={`${idPrefix}-fixed-items`}
                            label={label}
                            value={d.fixedItems}
                            defaultItems={defaultFixedItems}
                            catalogItems={fixedCatalog}
                            compact
                            onChange={(fixedItems) => update(k, { fixedItems })}
                          />
                        )}
                      </div>
                    );
                  })}
                  {dinnerSameAsLunch && (
                    <p className="muted small">Jantar: mesmo cardápio do almoço.</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {emptied.length > 0 && (
        <p className="muted">
          Apagar o prato principal aqui não remove uma refeição já cadastrada — para remover, use a
          lista em “Uma refeição”.
        </p>
      )}

      {error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}
      {success && <p className="notice notice--success">{success}</p>}

      <div className="row row--between row--wrap">
        <span className="muted">
          {toSave.length === 0
            ? 'Nenhuma alteração para salvar.'
            : `${toSave.length} ${toSave.length === 1 ? 'refeição alterada' : 'refeições alteradas'}.`}
        </span>
        <button
          type="button"
          className="btn btn-primary"
          onClick={save}
          disabled={saving || loading || toSave.length === 0}
        >
          <Save size={16} /> {saving ? 'Salvando…' : 'Salvar semana'}
        </button>
      </div>
    </div>
  );
}

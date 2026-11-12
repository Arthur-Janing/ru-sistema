import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  RotateCcw,
  Save,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/Dialog';
import { MealIcon } from '../../components/MealIcon';
import { Switch } from '../../components/Switch';
import { api, ApiError } from '../../lib/api';
import { activeNamesByUse } from '../../lib/dishes';
import { formatDatePtBr, formatWeekdayLong, todayISO, weekRange } from '../../lib/dates';
import { addDays } from '../../lib/evaluation';
import { MAX_FIXED_ITEMS, parseFixedItemsText } from '../../lib/fixedItems';
import { MEAL_LABELS, MEAL_SHORT_LABELS, MEALS } from '../../lib/meals';
import { isMenuSettings } from '../../lib/menuCache';
import { buildItemFlags, EMPTY_DISH_FLAGS, EMPTY_GARNISH_FLAGS } from '../../lib/menuFlags';
import {
  emptyNutritionFields,
  nutritionFormFields,
  parseNutritionForm,
  type NutritionFormFields,
} from '../../lib/nutrition';
import type { Dish, DishFlags, GarnishFlags, Meal, MenuEntry, MenuSettings } from '../../types';
import { DishPicker } from './DishPicker';
import { FixedItemsField } from './FixedItemsField';
import { FlagFields } from './FlagFields';

// Tudo o que uma refeição tem, como texto de formulário.
interface Draft {
  mainDish: string;
  mainFlags: DishFlags;
  garnish: string;
  garnishFlags: GarnishFlags;
  salads: string;
  dessert: string;
  sides: string;
  // itens fixos só desta refeição, um por linha; null = lista padrão
  fixedItems: string | null;
  nutrition: NutritionFormFields;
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
  sides: '',
  fixedItems: null,
  nutrition: emptyNutritionFields,
};

const NUTRITION_AMOUNT_INPUTS: {
  key: Exclude<keyof NutritionFormFields, 'alergenos'>;
  label: string;
}[] = [
  { key: 'calorias', label: 'Calorias (kcal)' },
  { key: 'proteinas', label: 'Proteínas (g)' },
  { key: 'carboidratos', label: 'Carboidratos (g)' },
  { key: 'gorduras', label: 'Gorduras (g)' },
];

const MEALS_PER_WEEK = 7 * MEALS.length;

function keyOf(date: string, meal: Meal) {
  return `${date}|${meal}`;
}

function splitKey(key: string) {
  const [date, meal] = key.split('|') as [string, Meal];
  return { date, meal };
}

// "Almoço de 09/11/2026" — nome da refeição em mensagens e leitores de tela
function labelOf(date: string, meal: Meal) {
  return `${MEAL_LABELS[meal]} de ${formatDatePtBr(date)}`;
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
    sides: entry.sides ?? '',
    fixedItems: entry.fixed_items ? entry.fixed_items.join('\n') : null,
    nutrition: nutritionFormFields(entry.nutrition_info),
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

// compara o que seria gravado ("30,5" e "30.5" são a mesma coisa); com valor
// inválido digitado, compara o texto
function sameNutrition(a: NutritionFormFields, b: NutritionFormFields) {
  const left = parseNutritionForm(a);
  const right = parseNutritionForm(b);
  if (left.error || right.error) return JSON.stringify(a) === JSON.stringify(b);
  return JSON.stringify(left.info ?? {}) === JSON.stringify(right.info ?? {});
}

function sameDraft(a: Draft, b: Draft) {
  return (
    a.mainDish.trim() === b.mainDish.trim() &&
    a.garnish.trim() === b.garnish.trim() &&
    a.salads.trim() === b.salads.trim() &&
    a.dessert.trim() === b.dessert.trim() &&
    a.sides.trim() === b.sides.trim() &&
    sameFlags(a.mainFlags, b.mainFlags) &&
    (a.garnish.trim() === '' || sameFlags(a.garnishFlags, b.garnishFlags)) &&
    sameFixedItems(a.fixedItems, b.fixedItems) &&
    sameNutrition(a.nutrition, b.nutrition)
  );
}

// algo preenchido além do prato principal (refeição pela metade)
function hasOtherContent(d: Draft) {
  return [d.garnish, d.salads, d.dessert, d.sides].some((text) => text.trim() !== '');
}

function hasDetails(d: Draft) {
  return d.sides.trim() !== '' || !sameNutrition(d.nutrition, emptyNutritionFields);
}

// "Jantar igual ao almoço" por dia (`date` -> ligado?). No RU o jantar costuma
// repetir o almoço, então o dia vazio começa ligado: preencher o almoço já
// preenche o jantar. Dia em que o cadastrado é diferente (jantar próprio, ou
// almoço ainda sem jantar) começa desligado — a tela abre mostrando exatamente
// o que está no ar, sem "alteração" que ninguém fez.
type MirrorMap = Record<string, boolean>;

function mirrorFromDrafts(days: string[], map: DraftMap): MirrorMap {
  return Object.fromEntries(
    days.map((date) => [
      date,
      sameDraft(map[keyOf(date, 'jantar')] ?? EMPTY, map[keyOf(date, 'almoco')] ?? EMPTY),
    ])
  );
}

type MealState = 'empty' | 'saved' | 'pending';

const MEAL_STATE_TEXT: Record<MealState, string> = {
  empty: 'Sem cardápio',
  saved: 'No cardápio',
  pending: 'Não salvo',
};

const MEAL_STATE_BADGE: Record<MealState, string> = {
  empty: 'badge',
  saved: 'badge badge--solid badge-green',
  pending: 'badge badge--solid badge-mustard',
};

function weekCaption(from: string, today: string) {
  const current = weekRange(today).from;
  if (from === current) return 'Semana atual';
  if (from === addDays(current, 7)) return 'Próxima semana';
  if (from === addDays(current, -7)) return 'Semana passada';
  return null;
}

interface Props {
  // avisa o pai que o cardápio mudou (pratos novos entram no catálogo)
  onSaved?: () => void;
  // catálogo de pratos (useDishes no pai): listas de escolha de cada campo
  dishes?: Dish[];
  // a tela está à mostra? (o pai a mantém montada ao trocar de sub-aba para
  // não perder o que foi digitado) — ao voltar, relê a lista padrão de itens fixos
  active?: boolean;
}

// RF01/RF02 — o cardápio inteiro numa tela só. A semana é a unidade: o
// navegador de dias mostra o que já está cadastrado em cada um (e o que falta),
// e o dia escolhido abre com as três refeições e todos os campos — prato,
// guarnição, saladas, sobremesa, marcações, itens fixos, acompanhamentos e
// informação nutricional. Serve igual para acertar uma refeição ou montar a
// semana: tudo o que for digitado fica num rascunho da semana e só o que mudou
// vai, num lote só, para POST /menu/bulk (upsert por data+refeição: ou grava
// tudo ou nada). Remover uma refeição é uma ação à parte, com confirmação
// (DELETE /menu/:id).
export function AdminMenuPlanner({ onSaved, dishes = [], active = true }: Props) {
  const [anchor, setAnchor] = useState(todayISO);
  const [selected, setSelected] = useState(todayISO);
  const { from, to, days } = weekRange(anchor);
  const day = days.includes(selected) ? selected : days[0];
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  const [draft, setDraft] = useState<DraftMap>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  // por dia: jantar igual ao almoço recolhe o jantar e grava a cópia do almoço
  const [mirror, setMirror] = useState<MirrorMap>({});
  // lista padrão de itens fixos ("Configurações"), que já vem marcada
  const [defaultFixedItems, setDefaultFixedItems] = useState<string[]>([]);
  const [removing, setRemoving] = useState<MenuEntry | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);
  // trocar de semana com alterações não salvas: data de destino à espera do "sim"
  const [pendingGo, setPendingGo] = useState<string | null>(null);
  const fixedCatalog = activeNamesByUse(dishes, 'fixo');

  useEffect(() => {
    if (!active) return;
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
  }, [active]);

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
  // (barato: 21 objetos por render)
  const loaded = draftsFromEntries(days, entries);
  const isMirrored = (date: string) => mirror[date] ?? true;
  const entryOf = (date: string, meal: Meal) =>
    entries.find((e) => e.date === date && e.meal === meal);

  // rascunho que vale: nos dias com "jantar igual ao almoço", o do jantar é o do almoço
  function effective(date: string, meal: Meal): Draft {
    const source = meal === 'jantar' && isMirrored(date) ? 'almoco' : meal;
    return draft[keyOf(date, source)] ?? EMPTY;
  }

  const allKeys = days.flatMap((date) => MEALS.map((meal) => keyOf(date, meal)));
  const changed = allKeys.filter((k) => {
    const { date, meal } = splitKey(k);
    return !sameDraft(effective(date, meal), loaded[k] ?? EMPTY);
  });
  const isFilled = (k: string) => {
    const { date, meal } = splitKey(k);
    return effective(date, meal).mainDish.trim() !== '';
  };
  const toSave = changed.filter(isFilled);
  // prato principal apagado: não é gravado (remover é pelo botão "Remover")
  const emptied = changed.filter((k) => !isFilled(k));
  const dirty = changed.length > 0;

  function stateOf(date: string, meal: Meal): MealState {
    const k = keyOf(date, meal);
    if (toSave.includes(k)) return 'pending';
    return entryOf(date, meal) ? 'saved' : 'empty';
  }

  // fechar ou recarregar a aba com alterações não salvas pede confirmação
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function update(k: string, patch: Partial<Draft>) {
    setSuccess(null);
    setDraft((current) => ({ ...current, [k]: { ...(current[k] ?? EMPTY), ...patch } }));
  }

  function go(date: string) {
    setAnchor(date);
    setSelected(date);
  }

  // dia da mesma semana troca na hora (o rascunho é da semana toda); outra
  // semana recarrega do servidor, então pergunta antes de perder o que foi digitado
  function requestGo(date: string) {
    if (!date) return;
    if (weekRange(date).from !== from && dirty) setPendingGo(date);
    else go(date);
  }

  function discard() {
    setDraft(loaded);
    setMirror(mirrorFromDrafts(days, loaded));
    setError(null);
    setSuccess(null);
  }

  async function save() {
    setError(null);
    setSuccess(null);

    const incomplete = emptied.find((k) => {
      const { date, meal } = splitKey(k);
      return hasOtherContent(effective(date, meal));
    });
    if (incomplete) {
      const { date, meal } = splitKey(incomplete);
      setSelected(date);
      setError(
        `${labelOf(date, meal)}: informe o prato principal` +
          (entryOf(date, meal) ? ' — para tirar a refeição do cardápio, use “Remover”.' : '.')
      );
      return;
    }

    const payload = [];
    for (const k of toSave) {
      const { date, meal } = splitKey(k);
      const d = effective(date, meal);
      const nutrition = parseNutritionForm(d.nutrition);
      const fixedItems = d.fixedItems === null ? undefined : parseFixedItemsText(d.fixedItems);
      const problem =
        nutrition.error ??
        (fixedItems && fixedItems.length > MAX_FIXED_ITEMS
          ? `no máximo ${MAX_FIXED_ITEMS} itens fixos.`
          : null);
      if (problem) {
        setSelected(date);
        setError(`${labelOf(date, meal)}: ${problem}`);
        return;
      }
      payload.push({
        date,
        meal,
        mainDish: d.mainDish.trim(),
        garnish: d.garnish.trim() || undefined,
        salads: d.salads.trim() || undefined,
        dessert: d.dessert.trim() || undefined,
        sides: d.sides.trim() || undefined,
        itemFlags: buildItemFlags(d.mainFlags, d.garnish, d.garnishFlags),
        fixedItems,
        nutritionInfo: nutrition.info,
      });
    }
    if (payload.length === 0) {
      setError(
        'Nada para gravar: refeição sem prato principal não é salva. Para tirar uma refeição do cardápio, use “Remover”.'
      );
      return;
    }

    setSaving(true);
    try {
      const response = await api.post<MenuEntry[]>('/menu/bulk', { entries: payload });
      const saved = Array.isArray(response) ? response : [];

      setEntries((current) => {
        const map = new Map(current.map((e) => [keyOf(e.date, e.meal), e]));
        for (const e of saved) map.set(keyOf(e.date, e.meal), e);
        return [...map.values()];
      });
      // os campos passam a mostrar o que ficou gravado (texto aparado etc.)
      setDraft((current) => ({
        ...current,
        ...Object.fromEntries(saved.map((e) => [keyOf(e.date, e.meal), draftOf(e)])),
      }));
      setSuccess(
        `${payload.length} ${payload.length === 1 ? 'refeição salva' : 'refeições salvas'}. Já aparece no cardápio público.`
      );
      onSaved?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar o cardápio.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(entry: MenuEntry) {
    setRemovingBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await api.delete(`/menu/${entry.id}`);
      setEntries((list) => list.filter((item) => item.id !== entry.id));
      setDraft((current) => ({ ...current, [keyOf(entry.date, entry.meal)]: { ...EMPTY } }));
      // tirou o almoço e o jantar continua no ar: mostra o jantar, que deixou
      // de ser "igual ao almoço"
      if (entry.meal === 'almoco' && entryOf(entry.date, 'jantar')) {
        setMirror((current) => ({ ...current, [entry.date]: false }));
      }
      setSuccess(`${labelOf(entry.date, entry.meal)} saiu do cardápio.`);
      onSaved?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover a refeição.');
    } finally {
      setRemovingBusy(false);
      setRemoving(null);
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
  const caption = weekCaption(from, today);
  const dayMirrored = isMirrored(day);
  const dayHasEmptied = emptied.some((k) => splitKey(k).date === day);

  function renderMeal(meal: Meal) {
    const k = keyOf(day, meal);
    const label = labelOf(day, meal);
    const idPrefix = `plan-${day}-${meal}`;
    const d = draft[k] ?? EMPTY;
    const state = stateOf(day, meal);
    const existing = entryOf(day, meal);
    const mirrored = meal === 'jantar' && dayMirrored;

    return (
      <section key={k} className={`plan-meal plan-meal--${meal}`} aria-label={label}>
        <div className="plan-meal__head">
          <span className="plan-meal__name">
            <MealIcon meal={meal} size={18} />
            {MEAL_LABELS[meal]}
          </span>
          <div className="plan-meal__tools">
            <span className={MEAL_STATE_BADGE[state]}>{MEAL_STATE_TEXT[state]}</span>
            {meal === 'jantar' && (
              <Switch
                id={`plan-mirror-${day}`}
                compact
                label="Igual ao almoço"
                aria-label={`Jantar igual ao almoço — ${formatDatePtBr(day)}`}
                checked={dayMirrored}
                onChange={(e) => {
                  setSuccess(null);
                  setMirror((current) => ({ ...current, [day]: e.target.checked }));
                }}
              />
            )}
            {existing && !mirrored && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Remover ${label}`}
                onClick={() => setRemoving(existing)}
              >
                <Trash2 size={15} /> Remover
              </button>
            )}
          </div>
        </div>

        {mirrored ? (
          <p className="plan-meal__same">
            Jantar: mesmo cardápio do almoço. Desligue “Igual ao almoço” quando o jantar deste dia
            for diferente.
          </p>
        ) : (
          <div className="plan-meal__body">
            <div className="plan-meal__grid">
              <div className="field">
                <label htmlFor={`${idPrefix}-main`}>Prato principal</label>
                <DishPicker
                  id={`${idPrefix}-main`}
                  category="carne"
                  dishes={dishes}
                  aria-label={`Prato principal — ${label}`}
                  placeholder="Escolha da lista ou digite"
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
                    idPrefix={`${idPrefix}-main-flags`}
                    flags={d.mainFlags}
                    onChange={(flags) => update(k, { mainFlags: flags as DishFlags })}
                  />
                )}
              </div>
              <div className="field">
                <label htmlFor={`${idPrefix}-garnish`}>Guarnição</label>
                <DishPicker
                  id={`${idPrefix}-garnish`}
                  category="guarnicao"
                  dishes={dishes}
                  aria-label={`Guarnição — ${label}`}
                  placeholder="Opcional"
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
                    idPrefix={`${idPrefix}-garnish-flags`}
                    flags={d.garnishFlags}
                    withAnimalOrigin
                    onChange={(flags) => update(k, { garnishFlags: flags as GarnishFlags })}
                  />
                )}
              </div>
              <div className="field">
                <label htmlFor={`${idPrefix}-salads`}>Saladas</label>
                <DishPicker
                  id={`${idPrefix}-salads`}
                  category="salada"
                  dishes={dishes}
                  aria-label={`Saladas — ${label}`}
                  placeholder="Opcional (ex.: 2 opções)"
                  value={d.salads}
                  onChange={(salads) => update(k, { salads })}
                />
              </div>
              <div className="field">
                <label htmlFor={`${idPrefix}-dessert`}>Sobremesa</label>
                <DishPicker
                  id={`${idPrefix}-dessert`}
                  category="sobremesa"
                  dishes={dishes}
                  aria-label={`Sobremesa — ${label}`}
                  placeholder="Opcional"
                  value={d.dessert}
                  onChange={(dessert) => update(k, { dessert })}
                />
              </div>
            </div>

            {existing && d.mainDish.trim() === '' && (
              <p className="field__hint">
                Apagar o prato principal não tira a refeição do cardápio — para isso, use “Remover”.
              </p>
            )}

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

            <details className="plan-meal__more">
              <summary className="details-summary">
                Acompanhamentos e informação nutricional
                {hasDetails(d) ? ' · preenchido' : ' (opcional)'}
              </summary>
              <div className="stack" style={{ marginTop: 'var(--space-3)' }}>
                <div className="field">
                  <label htmlFor={`${idPrefix}-sides`}>Outros acompanhamentos</label>
                  <input
                    id={`${idPrefix}-sides`}
                    className="input"
                    maxLength={200}
                    value={d.sides}
                    onChange={(e) => update(k, { sides: e.target.value })}
                  />
                </div>
                <div className="grid-2">
                  {NUTRITION_AMOUNT_INPUTS.map(({ key, label: fieldLabel }) => (
                    <div className="field" key={key}>
                      <label htmlFor={`${idPrefix}-${key}`}>{fieldLabel}</label>
                      <input
                        id={`${idPrefix}-${key}`}
                        type="number"
                        min="0"
                        step="any"
                        inputMode="decimal"
                        className="input"
                        value={d.nutrition[key]}
                        onChange={(e) =>
                          update(k, { nutrition: { ...d.nutrition, [key]: e.target.value } })
                        }
                      />
                    </div>
                  ))}
                </div>
                <div className="field">
                  <label htmlFor={`${idPrefix}-alergenos`}>Alérgenos</label>
                  <input
                    id={`${idPrefix}-alergenos`}
                    className="input"
                    placeholder="glúten, leite, ovos"
                    value={d.nutrition.alergenos}
                    onChange={(e) =>
                      update(k, { nutrition: { ...d.nutrition, alergenos: e.target.value } })
                    }
                  />
                </div>
              </div>
            </details>
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="planner">
      <div className="week-nav">
        <div className="row row--wrap">
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Semana anterior"
            onClick={() => requestGo(addDays(day, -7))}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Próxima semana"
            onClick={() => requestGo(addDays(day, 7))}
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={day === today}
            onClick={() => requestGo(today)}
          >
            Hoje
          </button>
          <div className="week-nav__range">
            <strong>
              {formatDatePtBr(from)} a {formatDatePtBr(to)}
            </strong>
            <span>
              {caption ? `${caption} · ` : ''}
              {loading ? 'carregando…' : `${entries.length} de ${MEALS_PER_WEEK} refeições no ar`}
            </span>
          </div>
        </div>
        <div className="row row--wrap">
          <div className="week-nav__date">
            <input
              type="date"
              className="input"
              aria-label="Ir para a data"
              value={day}
              onChange={(e) => requestGo(e.target.value)}
            />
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
      </div>

      <div className="planner__body">
        <nav className="plan-days" aria-label="Dias da semana">
          {days.map((date) => {
            const states = MEALS.map((meal) => stateOf(date, meal));
            const filled = states.filter((s) => s !== 'empty').length;
            const pending = states.includes('pending');
            const weekday = formatWeekdayLong(date);
            return (
              <button
                key={date}
                type="button"
                className={`plan-day${date === today ? ' plan-day--today' : ''}`}
                aria-current={date === day ? 'true' : undefined}
                aria-label={`${weekday}, ${formatDatePtBr(date)} — ${filled} de ${MEALS.length} refeições${pending ? ', com alterações não salvas' : ''}`}
                onClick={() => setSelected(date)}
              >
                <span className="plan-day__date">
                  <span className="plan-day__dow">{weekday.slice(0, 3)}</span>
                  <strong className="plan-day__num">{date.slice(8, 10)}</strong>
                </span>
                <span className="plan-day__dots" aria-hidden="true">
                  {MEALS.map((meal, i) => (
                    <i key={meal} className={`is-${states[i]}`} />
                  ))}
                </span>
                <span className="plan-day__meals" aria-hidden="true">
                  {MEALS.map((meal, i) => {
                    const name =
                      states[i] === 'pending'
                        ? effective(date, meal).mainDish.trim()
                        : (entryOf(date, meal)?.main_dish ?? '');
                    return (
                      <span key={meal} className={`plan-day__meal is-${states[i]}`}>
                        <i />
                        <b>{MEAL_SHORT_LABELS[meal]}</b>
                        <span>{name || '—'}</span>
                      </span>
                    );
                  })}
                </span>
              </button>
            );
          })}
        </nav>

        <section className="panel plan-editor" aria-labelledby="plan-editor-title">
          <div className="plan-editor__head">
            <h2 id="plan-editor-title" className="plan-editor__title">
              {formatWeekdayLong(day)}
              <span className="muted">
                {formatDatePtBr(day)}
                {day === today ? ' · hoje' : ''}
              </span>
            </h2>
            {/* liga/desliga de uma vez em todos os dias; fica ligado só com todos ligados */}
            <Switch
              id="plan-mirror-all"
              compact
              label="Jantar igual ao almoço na semana toda"
              checked={days.every(isMirrored)}
              disabled={loading}
              onChange={(e) => {
                setSuccess(null);
                setMirror(Object.fromEntries(days.map((date) => [date, e.target.checked])));
              }}
            />
          </div>

          {loading ? (
            <div className="stack--tight" aria-busy="true">
              <div className="skeleton" style={{ height: 150 }} />
              <div className="skeleton" style={{ height: 150 }} />
              <div className="skeleton" style={{ height: 56 }} />
            </div>
          ) : (
            MEALS.map(renderMeal)
          )}

          <div className="row row--between row--wrap">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => requestGo(addDays(day, -1))}
            >
              <ChevronLeft size={16} /> Dia anterior
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => requestGo(addDays(day, 1))}
            >
              Próximo dia <ChevronRight size={16} />
            </button>
          </div>
        </section>
      </div>

      {/* gruda no pé da tela só quando há o que salvar ou um aviso para ler */}
      <div className={`plan-footer${dirty || error || success ? ' plan-footer--stuck' : ''}`}>
        {error && (
          <p className="notice notice--error" role="alert">
            <TriangleAlert size={18} />
            {error}
          </p>
        )}
        {success && (
          <p className="notice notice--success" role="status">
            {success}
          </p>
        )}
        <div className={`plan-savebar${toSave.length > 0 ? ' plan-savebar--dirty' : ''}`}>
          <span className={toSave.length > 0 ? 'plan-savebar__count' : 'muted'}>
            {toSave.length === 0
              ? 'Nenhuma alteração para salvar.'
              : `${toSave.length} ${toSave.length === 1 ? 'refeição alterada' : 'refeições alteradas'}.`}
            {toSave.length === 0 && dayHasEmptied
              ? ' Refeição sem prato principal não é gravada.'
              : ''}
          </span>
          <div className="row row--wrap">
            {dirty && (
              <button type="button" className="btn btn-sm" onClick={discard} disabled={saving}>
                <RotateCcw size={15} /> Descartar
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={save}
              disabled={saving || loading || !dirty}
            >
              <Save size={16} /> {saving ? 'Salvando…' : 'Salvar alterações'}
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={removing !== null}
        title="Remover do cardápio?"
        confirmLabel="Remover"
        danger
        busy={removingBusy}
        onConfirm={() => removing && remove(removing)}
        onCancel={() => setRemoving(null)}
      >
        {removing && (
          <p>
            {MEAL_LABELS[removing.meal]} de {formatWeekdayLong(removing.date).toLowerCase()},{' '}
            {formatDatePtBr(removing.date)}: <strong>{removing.main_dish}</strong>. A refeição deixa
            de aparecer no cardápio público.
          </p>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingGo !== null}
        title="Sair desta semana sem salvar?"
        confirmLabel="Descartar e sair"
        cancelLabel="Continuar editando"
        danger
        onConfirm={() => {
          if (pendingGo) go(pendingGo);
          setPendingGo(null);
        }}
        onCancel={() => setPendingGo(null)}
      >
        <p>
          {changed.length === 1
            ? 'Há 1 refeição alterada'
            : `Há ${changed.length} refeições alteradas`}{' '}
          nesta semana que ainda não {changed.length === 1 ? 'foi salva' : 'foram salvas'}. Ao mudar
          de semana, o que foi digitado se perde.
        </p>
      </ConfirmDialog>
    </div>
  );
}

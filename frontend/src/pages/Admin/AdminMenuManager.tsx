import { useEffect, useState, type FormEvent } from 'react';
import { TriangleAlert, Trash2, UtensilsCrossed } from 'lucide-react';
import { ConfirmDialog } from '../../components/Dialog';
import { MealIcon } from '../../components/MealIcon';
import { useDishes } from '../../hooks/useDishes';
import { api, ApiError } from '../../lib/api';
import { activeNamesByUse } from '../../lib/dishes';
import { addDays } from '../../lib/evaluation';
import { MAX_FIXED_ITEMS, parseFixedItemsText } from '../../lib/fixedItems';
import { isMenuSettings } from '../../lib/menuCache';
import { formatDatePtBr, formatWeekdayLong, todayISO, weekRange } from '../../lib/dates';
import { compareMeals, MEAL_LABELS, MEAL_SHORT_LABELS, MEALS } from '../../lib/meals';
import { buildItemFlags, EMPTY_DISH_FLAGS, EMPTY_GARNISH_FLAGS } from '../../lib/menuFlags';
import {
  emptyNutritionFields,
  parseNutritionForm,
  type NutritionFormFields,
} from '../../lib/nutrition';
import type { DishFlags, GarnishFlags, Meal, MenuEntry, MenuSettings } from '../../types';
import { AdminDishes } from './AdminDishes';
import { AdminMenuProduction } from './AdminMenuProduction';
import { AdminMenuSettings } from './AdminMenuSettings';
import { AdminMenuWeek } from './AdminMenuWeek';
import { DishPicker } from './DishPicker';
import { FixedItemsField } from './FixedItemsField';

const emptyForm = {
  // preenchida ao abrir a tela (todayISO() aqui seria o dia em que o módulo
  // carregou — num PWA aberto desde ontem, o formulário começava em ontem)
  date: '',
  meal: 'almoco' as Meal,
  mainDish: '',
  mainFlags: EMPTY_DISH_FLAGS,
  garnish: '',
  garnishFlags: EMPTY_GARNISH_FLAGS,
  salads: '',
  dessert: '',
  sides: '',
  // itens fixos só desta refeição (um por linha); null = lista padrão
  fixedItems: null as string | null,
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

type Mode = 'uma' | 'semana' | 'pratos' | 'producao' | 'config';

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: 'uma', label: 'Uma refeição' },
  { value: 'semana', label: 'Semana inteira' },
  { value: 'pratos', label: 'Pratos' },
  { value: 'producao', label: 'Produção e resto' },
  { value: 'config', label: 'Configurações' },
];

// Caixas de sim/não de um item: "Contém lácteos", "Contém glúten" e, na
// guarnição, "Adição intencional de origem animal" (como o quadro do RU).
export function FlagFields({
  idPrefix,
  flags,
  onChange,
  withAnimalOrigin,
}: {
  idPrefix: string;
  flags: DishFlags | GarnishFlags;
  onChange: (flags: DishFlags | GarnishFlags) => void;
  withAnimalOrigin?: boolean;
}) {
  const items: { key: keyof GarnishFlags; label: string }[] = [
    { key: 'lactose', label: 'Contém lácteos' },
    { key: 'gluten', label: 'Contém glúten' },
    ...(withAnimalOrigin
      ? [{ key: 'animal_origin' as const, label: 'Adição de origem animal' }]
      : []),
  ];
  return (
    <div className="flag-fields">
      {items.map(({ key, label }) => (
        <label key={key} className="checkbox-field" htmlFor={`${idPrefix}-${key}`}>
          <input
            id={`${idPrefix}-${key}`}
            type="checkbox"
            checked={Boolean((flags as GarnishFlags)[key])}
            onChange={(e) => onChange({ ...flags, [key]: e.target.checked })}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

// RF01 Cadastro de Cardápio / RF02 Atualização de Cardápio.
// POST /menu faz upsert por (date, meal), então o mesmo formulário serve
// tanto para cadastrar quanto para atualizar uma entrada existente. O modo
// "Semana inteira" (AdminMenuWeek) cadastra os 7 dias de uma vez, "Pratos"
// (AdminDishes) cuida do catálogo em que os campos escolhem o prato e
// "Configurações" (AdminMenuSettings), dos itens fixos, da nutricionista e
// do aviso.
export function AdminMenuManager() {
  const [mode, setMode] = useState<Mode>('uma');
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(() => ({ ...emptyForm, date: todayISO() }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [removing, setRemoving] = useState<MenuEntry | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);
  // No RU o jantar costuma repetir o almoço: ao salvar o almoço, grava o
  // jantar igual (desligável quando for diferente)
  const [mirrorDinner, setMirrorDinner] = useState(true);
  // lista padrão de itens fixos ("Configurações"), que já vem marcada em
  // cada refeição; [] enquanto não carrega ou se a API falhar
  const [defaultFixedItems, setDefaultFixedItems] = useState<string[]>([]);
  // catálogo de pratos (sql/029): as listas de escolha dos campos
  const { dishes, setDishes, reload: reloadDishes } = useDishes();
  const fixedCatalog = activeNamesByUse(dishes, 'fixo');

  async function loadEntries() {
    setLoading(true);
    setError(null);
    try {
      // janela de 2 semanas (semana atual + próxima) para gerenciar o cardápio
      // à frente — tudo em data local (toISOString daria o dia em UTC, que à
      // noite já é o dia seguinte e deslocava a janela)
      const today = todayISO();
      const { from } = weekRange(today);
      const { to } = weekRange(addDays(today, 7));
      const data = await api.get<MenuEntry[]>(`/menu?from=${from}&to=${to}`);
      setEntries(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o cardápio');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEntries();
  }, []);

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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!form.date) {
      setError('Informe a data da refeição.');
      return;
    }

    if (!form.mainDish.trim()) {
      setError('Informe o prato principal.');
      return;
    }

    const nutrition = parseNutritionForm(form.nutrition);
    if (nutrition.error) {
      setError(nutrition.error);
      return;
    }

    const fixedItems = form.fixedItems === null ? undefined : parseFixedItemsText(form.fixedItems);
    if (fixedItems && fixedItems.length > MAX_FIXED_ITEMS) {
      setError(`No máximo ${MAX_FIXED_ITEMS} itens fixos.`);
      return;
    }

    const payload = {
      date: form.date,
      meal: form.meal,
      mainDish: form.mainDish.trim(),
      garnish: form.garnish.trim() || undefined,
      salads: form.salads.trim() || undefined,
      dessert: form.dessert.trim() || undefined,
      sides: form.sides.trim() || undefined,
      itemFlags: buildItemFlags(form.mainFlags, form.garnish, form.garnishFlags),
      fixedItems,
      nutritionInfo: nutrition.info,
    };
    const alsoDinner = form.meal === 'almoco' && mirrorDinner;

    setSaving(true);
    try {
      if (alsoDinner) {
        await api.post('/menu/bulk', {
          entries: [payload, { ...payload, meal: 'jantar' as Meal }],
        });
      } else {
        await api.post('/menu', payload);
      }
      setSuccess(
        alsoDinner ? 'Cardápio salvo para almoço e jantar.' : 'Cardápio salvo com sucesso.'
      );
      setForm((f) => ({ ...emptyForm, date: f.date, meal: f.meal }));
      // pratos novos digitados entraram no catálogo (backend)
      await Promise.all([loadEntries(), reloadDishes()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar o cardápio.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(entry: MenuEntry) {
    setRemovingBusy(true);
    try {
      await api.delete(`/menu/${entry.id}`);
      setEntries((list) => list.filter((item) => item.id !== entry.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover a entrada.');
    } finally {
      setRemovingBusy(false);
      setRemoving(null);
    }
  }

  const sortedEntries = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || compareMeals(a.meal, b.meal)
  );

  // lista agrupada por dia (um bloco por data, refeições na ordem do dia)
  const entriesByDate: [string, MenuEntry[]][] = [];
  for (const entry of sortedEntries) {
    const last = entriesByDate[entriesByDate.length - 1];
    if (last && last[0] === entry.date) last[1].push(entry);
    else entriesByDate.push([entry.date, [entry]]);
  }

  const modeSwitch = (
    <div className="field" style={{ maxWidth: 720 }}>
      <label id="menu-mode-label">Como cadastrar</label>
      <div className="segmented segmented--wrap" role="group" aria-labelledby="menu-mode-label">
        {MODE_OPTIONS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );

  if (mode === 'semana') {
    return (
      <div className="stack">
        {modeSwitch}
        <AdminMenuWeek
          dishes={dishes}
          onSaved={() => {
            loadEntries();
            reloadDishes();
          }}
        />
      </div>
    );
  }

  if (mode === 'pratos') {
    return (
      <div className="stack">
        {modeSwitch}
        <AdminDishes dishes={dishes} onDishesChange={setDishes} />
      </div>
    );
  }

  if (mode === 'producao') {
    return (
      <div className="stack">
        {modeSwitch}
        <AdminMenuProduction />
      </div>
    );
  }

  if (mode === 'config') {
    return (
      <div className="stack">
        {modeSwitch}
        <AdminMenuSettings />
      </div>
    );
  }

  return (
    <div className="stack">
      {modeSwitch}

      <div className="split">
        <form onSubmit={handleSubmit} className="panel stack">
          <h2>Cadastrar / atualizar cardápio</h2>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="menu-form-date">Data</label>
              <input
                id="menu-form-date"
                type="date"
                className="input"
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              />
            </div>
            <div className="field">
              <label id="menu-form-meal-label">Refeição</label>
              <div className="segmented" role="group" aria-labelledby="menu-form-meal-label">
                {MEALS.map((meal) => (
                  <button
                    key={meal}
                    type="button"
                    aria-pressed={form.meal === meal}
                    aria-label={MEAL_LABELS[meal]}
                    onClick={() => setForm((f) => ({ ...f, meal }))}
                  >
                    {MEAL_SHORT_LABELS[meal]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {form.meal === 'almoco' && (
            <label className="checkbox-field" htmlFor="menu-form-mirror-dinner">
              <input
                id="menu-form-mirror-dinner"
                type="checkbox"
                checked={mirrorDinner}
                onChange={(e) => setMirrorDinner(e.target.checked)}
              />
              Jantar com o mesmo cardápio do almoço
            </label>
          )}

          <div className="field">
            <label htmlFor="menu-form-main">Prato principal</label>
            <DishPicker
              id="menu-form-main"
              category="carne"
              dishes={dishes}
              placeholder="Escolha da lista ou digite um prato novo"
              value={form.mainDish}
              onChange={(mainDish) => setForm((f) => ({ ...f, mainDish }))}
              onPick={(dish) =>
                setForm((f) => ({
                  ...f,
                  mainDish: dish.name,
                  mainFlags: { lactose: dish.lactose, gluten: dish.gluten },
                }))
              }
            />
            <FlagFields
              idPrefix="menu-form-main-flags"
              flags={form.mainFlags}
              onChange={(flags) => setForm((f) => ({ ...f, mainFlags: flags as DishFlags }))}
            />
          </div>

          <div className="field">
            <label htmlFor="menu-form-garnish">Guarnição</label>
            <DishPicker
              id="menu-form-garnish"
              category="guarnicao"
              dishes={dishes}
              placeholder="Ex.: macarrão ao molho pesto"
              value={form.garnish}
              onChange={(garnish) => setForm((f) => ({ ...f, garnish }))}
              onPick={(dish) =>
                setForm((f) => ({
                  ...f,
                  garnish: dish.name,
                  garnishFlags: {
                    lactose: dish.lactose,
                    gluten: dish.gluten,
                    animal_origin: dish.animal_origin,
                  },
                }))
              }
            />
            {form.garnish.trim() !== '' && (
              <FlagFields
                idPrefix="menu-form-garnish-flags"
                flags={form.garnishFlags}
                withAnimalOrigin
                onChange={(flags) =>
                  setForm((f) => ({ ...f, garnishFlags: flags as GarnishFlags }))
                }
              />
            )}
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="menu-form-salads">Saladas</label>
              <DishPicker
                id="menu-form-salads"
                category="salada"
                dishes={dishes}
                placeholder="Ex.: 2 opções"
                value={form.salads}
                onChange={(salads) => setForm((f) => ({ ...f, salads }))}
              />
            </div>
            <div className="field">
              <label htmlFor="menu-form-dessert">Sobremesa</label>
              <DishPicker
                id="menu-form-dessert"
                category="sobremesa"
                dishes={dishes}
                value={form.dessert}
                onChange={(dessert) => setForm((f) => ({ ...f, dessert }))}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="menu-form-sides">Outros acompanhamentos (opcional)</label>
            <input
              id="menu-form-sides"
              className="input"
              value={form.sides}
              onChange={(e) => setForm((f) => ({ ...f, sides: e.target.value }))}
            />
            <span className="field__hint">
              Os itens fixos (arroz, feijão, proteína vegetal…) já vêm marcados com a lista de
              “Configurações”. Se nesta refeição a lista for diferente, abra pela seta abaixo.
            </span>
          </div>

          <FixedItemsField
            id="menu-form-fixed-items"
            label={`${MEAL_LABELS[form.meal]} de ${formatDatePtBr(form.date)}`}
            value={form.fixedItems}
            defaultItems={defaultFixedItems}
            catalogItems={fixedCatalog}
            onChange={(fixedItems) => setForm((f) => ({ ...f, fixedItems }))}
          />

          <details>
            <summary className="details-summary">Informação nutricional (opcional)</summary>
            <div className="stack" style={{ marginTop: 'var(--space-3)' }}>
              <div className="grid-2">
                {NUTRITION_AMOUNT_INPUTS.map(({ key, label }) => (
                  <div className="field" key={key}>
                    <label htmlFor={`menu-form-${key}`}>{label}</label>
                    <input
                      id={`menu-form-${key}`}
                      type="number"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      className="input"
                      value={form.nutrition[key]}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          nutrition: { ...f.nutrition, [key]: e.target.value },
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
              <div className="field">
                <label htmlFor="menu-form-alergenos">Alérgenos</label>
                <input
                  id="menu-form-alergenos"
                  className="input"
                  placeholder="glúten, leite, ovos"
                  value={form.nutrition.alergenos}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      nutrition: { ...f.nutrition, alergenos: e.target.value },
                    }))
                  }
                />
              </div>
            </div>
          </details>

          {error && (
            <p className="notice notice--error">
              <TriangleAlert size={18} />
              {error}
            </p>
          )}
          {success && <p className="notice notice--success">{success}</p>}

          <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar cardápio'}
          </button>
        </form>

        <div className="panel">
          <div className="panel-head">
            <h2>Próximos dias cadastrados</h2>
            {!loading && sortedEntries.length > 0 && (
              <span className="muted small">
                {sortedEntries.length} {sortedEntries.length === 1 ? 'refeição' : 'refeições'} ·
                duas semanas
              </span>
            )}
          </div>
          {loading ? (
            <div className="stack--tight" aria-busy="true">
              <div className="skeleton" style={{ height: 56 }} />
              <div className="skeleton" style={{ height: 56 }} />
              <div className="skeleton" style={{ height: 56 }} />
            </div>
          ) : sortedEntries.length === 0 ? (
            <div className="empty-state">
              <UtensilsCrossed size={28} />
              <p>Nenhuma entrada cadastrada nas próximas duas semanas.</p>
            </div>
          ) : (
            entriesByDate.map(([date, items]) => (
              <section key={date} className="menu-admin-day" aria-label={formatDatePtBr(date)}>
                <h3 className="menu-admin-day__title">
                  {formatWeekdayLong(date)}
                  <span className="muted">
                    {formatDatePtBr(date)}
                    {date === todayISO() ? ' · hoje' : ''}
                  </span>
                </h3>
                {items.map((entry) => (
                  <div key={entry.id} className="menu-admin-row">
                    <div className="menu-admin-row__main">
                      <span className={`meal-tone--${entry.meal}`} aria-hidden="true">
                        <MealIcon meal={entry.meal} size={16} />
                      </span>
                      <div>
                        <span className={`menu-admin-row__meal meal-tone--${entry.meal}`}>
                          {MEAL_LABELS[entry.meal]}
                        </span>
                        <p className="menu-admin-row__dish">{entry.main_dish}</p>
                        {(entry.garnish || entry.dessert || entry.fixed_items) && (
                          <p className="menu-admin-row__extra">
                            {[
                              entry.garnish,
                              entry.dessert,
                              entry.fixed_items ? 'itens fixos ajustados' : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      className="btn btn-danger btn-sm btn-icon"
                      onClick={() => setRemoving(entry)}
                      aria-label={`Remover ${MEAL_LABELS[entry.meal].toLowerCase()} de ${formatDatePtBr(entry.date)}`}
                      type="button"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </section>
            ))
          )}
        </div>
      </div>

      <ConfirmDialog
        open={removing !== null}
        title="Remover do cardápio?"
        confirmLabel="Remover"
        danger
        busy={removingBusy}
        onConfirm={() => removing && handleDelete(removing)}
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
    </div>
  );
}

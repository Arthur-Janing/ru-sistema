import { useEffect, useState, type FormEvent } from 'react';
import { TriangleAlert, Trash2, UtensilsCrossed } from 'lucide-react';
import { ConfirmDialog } from '../../components/Dialog';
import { MealIcon } from '../../components/MealIcon';
import { api, ApiError } from '../../lib/api';
import { addDays } from '../../lib/evaluation';
import { formatDatePtBr, formatWeekdayLong, todayISO, weekRange } from '../../lib/dates';
import { compareMeals, MEAL_LABELS, MEAL_SHORT_LABELS, MEALS } from '../../lib/meals';
import {
  emptyNutritionFields,
  parseNutritionForm,
  type NutritionFormFields,
} from '../../lib/nutrition';
import type { Meal, MenuEntry } from '../../types';
import { AdminMenuWeek } from './AdminMenuWeek';

const emptyForm = {
  date: todayISO(),
  meal: 'almoco' as Meal,
  mainDish: '',
  sides: '',
  dessert: '',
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

type Mode = 'uma' | 'semana';

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: 'uma', label: 'Uma refeição' },
  { value: 'semana', label: 'Semana inteira' },
];

// RF01 Cadastro de Cardápio / RF02 Atualização de Cardápio.
// POST /menu faz upsert por (date, meal), então o mesmo formulário serve
// tanto para cadastrar quanto para atualizar uma entrada existente. O modo
// "Semana inteira" (AdminMenuWeek) cadastra os 7 dias de uma vez.
export function AdminMenuManager() {
  const [mode, setMode] = useState<Mode>('uma');
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [removing, setRemoving] = useState<MenuEntry | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);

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

    setSaving(true);
    try {
      await api.post('/menu', {
        date: form.date,
        meal: form.meal,
        mainDish: form.mainDish.trim(),
        sides: form.sides.trim() || undefined,
        dessert: form.dessert.trim() || undefined,
        nutritionInfo: nutrition.info,
      });
      setSuccess('Cardápio salvo com sucesso.');
      setForm((f) => ({ ...emptyForm, date: f.date, meal: f.meal }));
      await loadEntries();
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

  const modeSwitch = (
    <div className="field" style={{ maxWidth: 360 }}>
      <label id="menu-mode-label">Como cadastrar</label>
      <div className="segmented" role="group" aria-labelledby="menu-mode-label">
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
        <AdminMenuWeek onSaved={loadEntries} />
      </div>
    );
  }

  return (
    <div className="stack">
      {modeSwitch}

      <div className="split">
        <form onSubmit={handleSubmit} className="panel stack">
          <h2 style={{ fontSize: '1rem' }}>Cadastrar / atualizar cardápio</h2>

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

          <div className="field">
            <label htmlFor="menu-form-main">Prato principal</label>
            <input
              id="menu-form-main"
              className="input"
              value={form.mainDish}
              onChange={(e) => setForm((f) => ({ ...f, mainDish: e.target.value }))}
            />
          </div>

          <div className="field">
            <label htmlFor="menu-form-sides">Acompanhamentos</label>
            <input
              id="menu-form-sides"
              className="input"
              value={form.sides}
              onChange={(e) => setForm((f) => ({ ...f, sides: e.target.value }))}
            />
          </div>

          <div className="field">
            <label htmlFor="menu-form-dessert">Sobremesa</label>
            <input
              id="menu-form-dessert"
              className="input"
              value={form.dessert}
              onChange={(e) => setForm((f) => ({ ...f, dessert: e.target.value }))}
            />
          </div>

          <details>
            <summary
              style={{
                cursor: 'pointer',
                fontFamily: 'var(--font-display)',
                fontSize: '0.75rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              Informação nutricional (opcional)
            </summary>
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
            <ul className="stack--tight" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {sortedEntries.map((entry) => (
                <li
                  key={entry.id}
                  className="row row--between"
                  style={{
                    borderBottom: '1px solid var(--color-steel)',
                    paddingBottom: 'var(--space-2)',
                  }}
                >
                  <div className="row" style={{ gap: 'var(--space-3)', alignItems: 'flex-start' }}>
                    <span className={`meal-tone--${entry.meal}`} aria-hidden="true">
                      <MealIcon meal={entry.meal} size={18} />
                    </span>
                    <div>
                      <div className="row" style={{ gap: '0.4rem' }}>
                        <strong>{formatWeekdayLong(entry.date)}</strong>
                        <span className="muted">{formatDatePtBr(entry.date)}</span>
                      </div>
                      <p className="muted">{entry.main_dish}</p>
                    </div>
                  </div>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => setRemoving(entry)}
                    aria-label={`Remover ${MEAL_LABELS[entry.meal].toLowerCase()} de ${formatDatePtBr(entry.date)}`}
                    type="button"
                  >
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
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

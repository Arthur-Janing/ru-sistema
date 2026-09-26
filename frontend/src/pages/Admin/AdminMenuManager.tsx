import { useEffect, useState, type FormEvent } from 'react';
import { Moon, TriangleAlert, Trash2, Utensils, UtensilsCrossed } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, formatWeekdayLong, todayISO, weekRange } from '../../lib/dates';
import {
  emptyNutritionFields,
  parseNutritionForm,
  type NutritionFormFields,
} from '../../lib/nutrition';
import type { Meal, MenuEntry } from '../../types';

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

// RF01 Cadastro de Cardápio / RF02 Atualização de Cardápio.
// POST /menu faz upsert por (date, meal), então o mesmo formulário serve
// tanto para cadastrar quanto para atualizar uma entrada existente.
export function AdminMenuManager() {
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function loadEntries() {
    setLoading(true);
    setError(null);
    try {
      // janela de 2 semanas (semana atual + próxima) para gerenciar o cardápio à frente
      const { from } = weekRange(todayISO());
      const to = weekRange(
        new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      ).to;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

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

  async function handleDelete(id: string) {
    if (!confirm('Remover esta entrada do cardápio?')) return;
    try {
      await api.delete(`/menu/${id}`);
      setEntries((list) => list.filter((entry) => entry.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover a entrada.');
    }
  }

  const sortedEntries = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.meal.localeCompare(b.meal)
  );

  return (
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
              <button
                type="button"
                aria-pressed={form.meal === 'almoco'}
                onClick={() => setForm((f) => ({ ...f, meal: 'almoco' }))}
              >
                Almoço
              </button>
              <button
                type="button"
                aria-pressed={form.meal === 'jantar'}
                onClick={() => setForm((f) => ({ ...f, meal: 'jantar' }))}
              >
                Jantar
              </button>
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
                  <span
                    style={{
                      color:
                        entry.meal === 'almoco' ? 'var(--color-mustard-ink)' : 'var(--color-green)',
                    }}
                    aria-hidden="true"
                  >
                    {entry.meal === 'almoco' ? <Utensils size={18} /> : <Moon size={18} />}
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
                  onClick={() => handleDelete(entry.id)}
                  aria-label={`Remover ${entry.meal === 'almoco' ? 'almoço' : 'jantar'} de ${formatDatePtBr(entry.date)}`}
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
  );
}

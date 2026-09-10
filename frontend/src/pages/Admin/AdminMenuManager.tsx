import { useEffect, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, todayISO, weekRange } from '../../lib/dates';
import type { Meal, MenuEntry } from '../../types';

const emptyForm = {
  date: todayISO(),
  meal: 'almoco' as Meal,
  mainDish: '',
  sides: '',
  dessert: '',
};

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

    setSaving(true);
    try {
      await api.post('/menu', {
        date: form.date,
        meal: form.meal,
        mainDish: form.mainDish.trim(),
        sides: form.sides.trim() || undefined,
        dessert: form.dessert.trim() || undefined,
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <form
        onSubmit={handleSubmit}
        className="panel"
        style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
      >
        <h2 style={{ fontSize: '1rem' }}>Cadastrar / atualizar cardápio</h2>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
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
            <label htmlFor="menu-form-meal">Refeição</label>
            <select
              id="menu-form-meal"
              className="input"
              value={form.meal}
              onChange={(e) => setForm((f) => ({ ...f, meal: e.target.value as Meal }))}
            >
              <option value="almoco">Almoço</option>
              <option value="jantar">Jantar</option>
            </select>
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

        {error && <p className="error-text">{error}</p>}
        {success && <p className="success-text">{success}</p>}

        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar cardápio'}
        </button>
      </form>

      <div className="panel">
        <h2 style={{ fontSize: '1rem', marginBottom: '0.75rem' }}>Próximos dias cadastrados</h2>
        {loading ? (
          <p className="muted">Carregando…</p>
        ) : entries.length === 0 ? (
          <p className="muted">Nenhuma entrada cadastrada nas próximas duas semanas.</p>
        ) : (
          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
            }}
          >
            {entries.map((entry) => (
              <li
                key={entry.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderBottom: '1px solid var(--color-steel)',
                  paddingBottom: '0.5rem',
                }}
              >
                <div>
                  <span className="badge badge-mustard">
                    {entry.meal === 'almoco' ? 'Almoço' : 'Jantar'}
                  </span>{' '}
                  <strong>{formatDatePtBr(entry.date)}</strong>
                  <p className="muted">{entry.main_dish}</p>
                </div>
                <button
                  className="btn btn-danger"
                  onClick={() => handleDelete(entry.id)}
                  aria-label="Remover entrada"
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

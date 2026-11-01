import { useEffect, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, Save, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, formatWeekdayLong, todayISO, weekRange } from '../../lib/dates';
import { addDays } from '../../lib/evaluation';
import { MEAL_LABELS, MEALS } from '../../lib/meals';
import type { Meal, MealProduction } from '../../types';

type Field = 'servedCount' | 'distributedKg' | 'leftoverKg' | 'surplusKg';
type Draft = Record<Field, string>;

const FIELDS: { key: Field; label: string; unit: string; integer: boolean }[] = [
  { key: 'servedCount', label: 'Refeições servidas', unit: '', integer: true },
  { key: 'distributedKg', label: 'Distribuído', unit: 'kg', integer: false },
  { key: 'leftoverKg', label: 'Resto', unit: 'kg', integer: false },
  { key: 'surplusKg', label: 'Sobra limpa', unit: 'kg', integer: false },
];

const EMPTY: Draft = { servedCount: '', distributedKg: '', leftoverKg: '', surplusKg: '' };
const keyOf = (date: string, meal: Meal) => `${date}|${meal}`;

// "210,5" ou "210.5" → 210.5; vazio → null; texto inválido → NaN
function parse(value: string): number | null {
  const trimmed = value.trim().replace(',', '.');
  return trimmed === '' ? null : Number(trimmed);
}

function toDraft(p: MealProduction): Draft {
  const s = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));
  return {
    servedCount: s(p.servedCount),
    distributedKg: s(p.distributedKg),
    leftoverKg: s(p.leftoverKg),
    surplusKg: s(p.surplusKg),
  };
}

// RF09–RF11 — refeições servidas e pesos da semana (sql/026). Tudo opcional:
// dá para começar só com as servidas. Mostra na hora o índice de
// resto-ingesta e o resto por pessoa de cada refeição.
export function AdminMenuProduction() {
  const [anchor, setAnchor] = useState(todayISO());
  const { from, to, days } = weekRange(anchor);
  const [loaded, setLoaded] = useState<{ from: string; drafts: Record<string, Draft> } | null>(
    null
  );
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const loading = loaded?.from !== from;

  useEffect(() => {
    let cancelled = false;
    api
      .get<MealProduction[]>(`/production?from=${from}&to=${to}`)
      .then((list) => {
        if (cancelled) return;
        const next = Object.fromEntries(list.map((p) => [keyOf(p.date, p.meal), toDraft(p)]));
        setLoaded({ from, drafts: next });
        setDrafts(next);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Não foi possível carregar a produção.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  function update(key: string, field: Field, value: string) {
    setSuccess(null);
    setDrafts((current) => ({ ...current, [key]: { ...(current[key] ?? EMPTY), [field]: value } }));
  }

  function changedEntries(): MealProduction[] | string {
    const entries: MealProduction[] = [];
    for (const date of days) {
      for (const meal of MEALS) {
        const key = keyOf(date, meal);
        const draft = drafts[key] ?? EMPTY;
        const before = loaded?.drafts[key] ?? EMPTY;
        if (FIELDS.every(({ key: f }) => draft[f].trim() === before[f].trim())) continue;

        const values = Object.fromEntries(
          FIELDS.map(({ key: f }) => [f, parse(draft[f])])
        ) as Record<Field, number | null>;
        const label = `${MEAL_LABELS[meal]} de ${formatDatePtBr(date)}`;
        for (const { key: f, label: fieldLabel, integer } of FIELDS) {
          const v = values[f];
          if (v !== null && (Number.isNaN(v) || v < 0 || (integer && !Number.isInteger(v)))) {
            return `${label}: "${fieldLabel}" precisa ser um número${integer ? ' inteiro' : ''} positivo.`;
          }
        }
        if (
          values.leftoverKg !== null &&
          values.distributedKg !== null &&
          values.leftoverKg > values.distributedKg
        ) {
          return `${label}: o resto não pode passar do peso distribuído.`;
        }
        entries.push({ date, meal, ...values });
      }
    }
    return entries;
  }

  const pending = changedEntries();
  const dirty = typeof pending === 'string' || pending.length > 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    const entries = changedEntries();
    if (typeof entries === 'string') {
      setError(entries);
      return;
    }
    if (entries.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      await api.put('/production', { entries });
      setLoaded({ from, drafts });
      setSuccess(
        `${entries.length} ${entries.length === 1 ? 'refeição salva' : 'refeições salvas'}.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a produção.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="stack" onSubmit={save}>
      <p className="muted">
        Para o dashboard calcular a taxa de participação (avaliações ÷ refeições servidas) e o
        índice de resto-ingesta (resto ÷ distribuído) de cada prato. Tudo é opcional; dá para
        começar só com as refeições servidas. Resto é o que volta no prato; sobra limpa é o que foi
        produzido e não chegou a ser servido.
      </p>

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

      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      {loading && !error ? (
        <div className="skeleton" style={{ height: 240 }} aria-busy="true" />
      ) : (
        <div className="table-wrap">
          <table className="table table--stack production-table">
            <thead>
              <tr>
                <th>Refeição</th>
                {FIELDS.map((f) => (
                  <th key={f.key}>
                    {f.label}
                    {f.unit && ` (${f.unit})`}
                  </th>
                ))}
                <th>Resto-ingesta</th>
              </tr>
            </thead>
            <tbody>
              {days.flatMap((date) =>
                MEALS.map((meal) => {
                  const key = keyOf(date, meal);
                  const draft = drafts[key] ?? EMPTY;
                  const distributed = parse(draft.distributedKg);
                  const leftover = parse(draft.leftoverKg);
                  const served = parse(draft.servedCount);
                  const index =
                    distributed && leftover !== null && distributed > 0
                      ? Math.round((leftover / distributed) * 1000) / 10
                      : null;
                  const perCapita =
                    leftover !== null && served ? Math.round((leftover * 1000) / served) : null;
                  const rowLabel = `${MEAL_LABELS[meal]} de ${formatWeekdayLong(date).toLocaleLowerCase('pt-BR')}, ${formatDatePtBr(date).slice(0, 5)}`;
                  return (
                    <tr key={key}>
                      <th scope="row" data-label="Refeição">
                        {meal === MEALS[0] && (
                          <span className="production-table__day">
                            {formatWeekdayLong(date)}, {formatDatePtBr(date).slice(0, 5)}
                          </span>
                        )}
                        {MEAL_LABELS[meal]}
                      </th>
                      {FIELDS.map((f) => (
                        <td key={f.key} data-label={f.label}>
                          <input
                            className="input input--number"
                            inputMode={f.integer ? 'numeric' : 'decimal'}
                            aria-label={`${f.label} — ${rowLabel}`}
                            value={draft[f.key]}
                            onChange={(e) => update(key, f.key, e.target.value)}
                          />
                        </td>
                      ))}
                      <td data-label="Resto-ingesta">
                        {index === null || Number.isNaN(index) ? (
                          <span className="muted">—</span>
                        ) : (
                          <>
                            {index.toLocaleString('pt-BR')}%
                            {perCapita !== null && !Number.isNaN(perCapita) && (
                              <span className="muted small"> · {perCapita} g/pessoa</span>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {success && !dirty && <p className="notice notice--success">{success}</p>}

      <div className="row row--wrap">
        <button type="submit" className="btn btn-primary" disabled={saving || loading || !dirty}>
          <Save size={16} /> {saving ? 'Salvando…' : 'Salvar semana'}
        </button>
      </div>
    </form>
  );
}

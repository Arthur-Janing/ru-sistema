import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Save, TriangleAlert } from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, formatWeekdayLong, todayISO, weekRange } from '../../lib/dates';
import { addDays } from '../../lib/evaluation';
import { MEAL_LABELS, MEALS } from '../../lib/meals';
import type { Meal, MenuEntry } from '../../types';

interface Draft {
  mainDish: string;
  sides: string;
  dessert: string;
}

// chave `${date}|${meal}` -> campos digitados
type DraftMap = Record<string, Draft>;

const EMPTY: Draft = { mainDish: '', sides: '', dessert: '' };

function keyOf(date: string, meal: Meal) {
  return `${date}|${meal}`;
}

function draftOf(entry: MenuEntry | undefined): Draft {
  return entry
    ? { mainDish: entry.main_dish, sides: entry.sides ?? '', dessert: entry.dessert ?? '' }
    : { ...EMPTY };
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

function sameDraft(a: Draft, b: Draft) {
  return (
    a.mainDish.trim() === b.mainDish.trim() &&
    a.sides.trim() === b.sides.trim() &&
    a.dessert.trim() === b.dessert.trim()
  );
}

interface Props {
  // avisa o pai (lista "Próximos dias cadastrados") que o cardápio mudou
  onSaved?: () => void;
}

// RF01/RF02 — cadastro da semana inteira de uma vez (7 dias × 3 refeições),
// em vez de 21 formulários separados. Manda só o que mudou para
// POST /menu/bulk (upsert por data+refeição), preservando a informação
// nutricional já cadastrada de cada refeição — ela continua sendo editada
// uma refeição por vez.
export function AdminMenuWeek({ onSaved }: Props) {
  const [anchor, setAnchor] = useState(todayISO());
  const { from, to, days } = weekRange(anchor);
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  const [draft, setDraft] = useState<DraftMap>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSuccess(null);

    api
      .get<MenuEntry[]>(`/menu?from=${from}&to=${to}`)
      .then((data) => {
        if (cancelled) return;
        setEntries(data);
        setDraft(draftsFromEntries(weekRange(from).days, data));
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
  const loaded = useMemo(() => draftsFromEntries(weekRange(from).days, entries), [from, entries]);

  const changed = Object.entries(draft).filter(([k, d]) => !sameDraft(d, loaded[k] ?? EMPTY));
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
          sides: d.sides.trim() || undefined,
          dessert: d.dessert.trim() || undefined,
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

      <p className="muted">
        Preencha o prato principal de cada refeição (acompanhamentos e sobremesa são opcionais). Só
        o que você alterar é enviado. A informação nutricional continua sendo editada em “Uma
        refeição”.
      </p>

      {loading ? (
        <div className="stack--tight" aria-busy="true">
          <div className="skeleton" style={{ height: 120 }} />
          <div className="skeleton" style={{ height: 120 }} />
        </div>
      ) : (
        <div className="week-editor">
          {days.map((date) => (
            <section key={date} className="panel week-day" aria-labelledby={`week-day-${date}`}>
              <h3 id={`week-day-${date}`} className="week-day__title">
                {formatWeekdayLong(date)}{' '}
                <span className="muted" style={{ textTransform: 'none' }}>
                  · {formatDatePtBr(date)}
                  {date === today ? ' · hoje' : ''}
                </span>
              </h3>
              <div className="week-day__meals">
                {MEALS.map((meal) => {
                  const k = keyOf(date, meal);
                  const d = draft[k] ?? EMPTY;
                  const label = `${MEAL_LABELS[meal]} de ${formatDatePtBr(date)}`;
                  return (
                    <div key={meal} className="week-meal">
                      <span className={`week-meal__name meal-tone--${meal}`}>
                        <MealIcon meal={meal} size={16} />
                        {MEAL_LABELS[meal]}
                      </span>
                      <input
                        className="input"
                        aria-label={`Prato principal — ${label}`}
                        placeholder="Prato principal"
                        maxLength={200}
                        value={d.mainDish}
                        onChange={(e) => update(k, { mainDish: e.target.value })}
                      />
                      <input
                        className="input"
                        aria-label={`Acompanhamentos — ${label}`}
                        placeholder="Acompanhamentos"
                        maxLength={500}
                        value={d.sides}
                        onChange={(e) => update(k, { sides: e.target.value })}
                      />
                      <input
                        className="input"
                        aria-label={`Sobremesa — ${label}`}
                        placeholder="Sobremesa"
                        maxLength={200}
                        value={d.dessert}
                        onChange={(e) => update(k, { dessert: e.target.value })}
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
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

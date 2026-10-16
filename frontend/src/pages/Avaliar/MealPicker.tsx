import { useEffect, useMemo, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { ChoiceGroup } from '../../components/ChoiceGroup';
import { MealIcon } from '../../components/MealIcon';
import { MenuEntryDetails } from '../../components/MenuEntryDetails';
import { api } from '../../lib/api';
import { formatWeekdayLong } from '../../lib/dates';
import { addDays, suggestMeals, type MealOption } from '../../lib/evaluation';
import { MEAL_LABELS, MEAL_SHORT_LABELS, MEALS } from '../../lib/meals';
import type { Meal, MenuEntry } from '../../types';

const OTHER = 'outra';

function dayLabel(date: string, today: string) {
  if (date === today) return 'Hoje';
  if (date === addDays(today, -1)) return 'Ontem';
  return `${formatWeekdayLong(date)}, ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

function key(option: MealOption) {
  return `${option.date}|${option.meal}`;
}

interface MealPickerProps {
  today: string;
  retroDays: number;
  value: MealOption | null;
  onChange: (value: MealOption | null) => void;
  error?: string;
}

// "Qual refeição você quer avaliar?" — a refeição avaliada é separada do
// momento da resposta: sugere as mais prováveis pela hora, mas deixa
// escolher qualquer refeição dentro da janela retroativa. A pergunta é o
// título do passo (AvaliarPage); aqui a legenda fica só para o leitor de tela.
export function MealPicker({ today, retroDays, value, onChange, error }: MealPickerProps) {
  const suggestions = useMemo(
    () => suggestMeals(today, new Date().getHours(), retroDays),
    [today, retroDays]
  );
  const [choice, setChoice] = useState<string | undefined>(value ? key(value) : undefined);
  const [otherDate, setOtherDate] = useState(today);
  const [otherMeal, setOtherMeal] = useState<Meal | undefined>();

  const earliest = addDays(today, -retroDays);

  // "Outra refeição" só vale com a refeição escolhida e a data dentro do prazo
  function otherOption(date: string, meal: Meal | undefined): MealOption | null {
    return meal && date >= earliest && date <= today ? { date, meal } : null;
  }

  function pick(next: string) {
    setChoice(next);
    if (next === OTHER) {
      // voltar para "Outra" reaproveita a data digitada antes — que também
      // precisa estar no prazo (antes ia para o envio e voltava como erro 400)
      onChange(otherOption(otherDate, otherMeal));
    } else {
      const [date, meal] = next.split('|');
      onChange({ date, meal: meal as Meal });
    }
  }

  function updateOther(date: string, meal: Meal | undefined) {
    setOtherDate(date);
    setOtherMeal(meal);
    onChange(otherOption(date, meal));
  }

  return (
    <div className="stack">
      <ChoiceGroup
        name="refeicao"
        legend="Qual refeição você quer avaliar?"
        hideLegend
        layout="list"
        required
        error={choice === OTHER ? undefined : error}
        value={choice}
        onChange={pick}
        options={[
          ...suggestions.map((option) => ({
            value: key(option),
            label: `${dayLabel(option.date, today)} – ${MEAL_LABELS[option.meal]}`,
          })),
          { value: OTHER, label: 'Outra refeição recente' },
        ]}
      />

      {choice === OTHER && (
        <div className="grid-2">
          <div className="field">
            <label htmlFor="outra-data">Data da refeição</label>
            <input
              id="outra-data"
              type="date"
              className="input"
              min={earliest}
              max={today}
              value={otherDate}
              onChange={(e) => updateOther(e.target.value || today, otherMeal)}
            />
            <span className="field__hint">
              Dá para avaliar refeições dos últimos {retroDays} dia(s).
            </span>
          </div>
          <ChoiceGroup
            name="outra-refeicao"
            legend="Refeição"
            value={otherMeal}
            error={error}
            onChange={(meal) => updateOther(otherDate, meal)}
            options={MEALS.map((meal) => ({ value: meal, label: MEAL_SHORT_LABELS[meal] }))}
          />
        </div>
      )}

      {value && <MenuPreview option={value} />}
    </div>
  );
}

// Mostra o cardápio divulgado da refeição escolhida, para a pessoa
// confirmar que está avaliando a refeição certa.
function MenuPreview({ option }: { option: MealOption }) {
  const [state, setState] = useState<{ date: string; entries: MenuEntry[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<MenuEntry[]>(`/menu?date=${option.date}`, { auth: false })
      .then((entries) => {
        if (!cancelled) setState({ date: option.date, entries });
      })
      .catch(() => {
        if (!cancelled) setState({ date: option.date, entries: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [option.date]);

  if (!state || state.date !== option.date) {
    return <div className="skeleton" style={{ height: 64 }} aria-hidden="true" />;
  }

  const entry = state.entries.find((e) => e.meal === option.meal);

  return (
    <div className={`meal-card meal-card--${option.meal}`} aria-live="polite">
      <div className="meal-card__head">
        <span className="meal-card__icon" aria-hidden="true">
          <MealIcon meal={option.meal} size={15} />
        </span>
        <span className="meal-card__label">Cardápio divulgado · {MEAL_LABELS[option.meal]}</span>
      </div>
      <div className="meal-card__body">
        {entry ? (
          <MenuEntryDetails entry={entry} />
        ) : (
          <p className="meal-card__empty">
            <UtensilsCrossed size={15} aria-hidden="true" /> O cardápio desta refeição não foi
            cadastrado.
          </p>
        )}
      </div>
    </div>
  );
}

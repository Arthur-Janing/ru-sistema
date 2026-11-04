import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { findDish, searchDishes, usesLabel } from '../../lib/dishes';
import type { Dish, DishCategory } from '../../types';

// Quantas opções a lista desenha de uma vez (a seção inteira cabe com
// folga; o teto só protege de um catálogo gigante).
const MAX_OPTIONS = 60;

const FLAG_LABELS = {
  lactose: 'Lácteos',
  gluten: 'Glúten',
  animal_origin: 'Origem animal',
} as const;

function containsLabels(dish: Dish): string[] {
  if (dish.category === 'carne') {
    return (['lactose', 'gluten'] as const).filter((k) => dish[k]).map((k) => FLAG_LABELS[k]);
  }
  if (dish.category === 'guarnicao') {
    return (['lactose', 'gluten', 'animal_origin'] as const)
      .filter((k) => dish[k])
      .map((k) => FLAG_LABELS[k]);
  }
  return [];
}

interface Props {
  id?: string;
  category: DishCategory;
  // catálogo inteiro (useDishes); aqui só entram os ativos desta seção
  dishes: Dish[];
  value: string;
  onChange: (value: string) => void;
  // escolheu um prato da lista: o pai preenche o nome e as marcações dele
  onPick?: (dish: Dish) => void;
  placeholder?: string;
  'aria-label'?: string;
  maxLength?: number;
}

/**
 * RF01/RF02 — campo de prato do cardápio com a lista do catálogo: ao clicar
 * ou digitar abre os pratos da seção (busca sem acento, por pedaço de
 * palavra); escolher um preenche o nome e, no pai, as marcações de lácteos,
 * glúten e origem animal. Continua aceitando texto livre — prato que não
 * está na lista entra no catálogo ao salvar o cardápio (backend).
 * Combobox no padrão ARIA: setas, Enter escolhe, Esc fecha.
 */
export function DishPicker({
  id,
  category,
  dishes,
  value,
  onChange,
  onPick,
  placeholder,
  'aria-label': ariaLabel,
  maxLength = 200,
}: Props) {
  const baseId = useId();
  const listId = `${baseId}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // digitou desde que entrou no campo — só aí o nome exato digitado conta
  // como escolha (sair de um campo já salvo não pode trocar as marcações)
  const dirty = useRef(false);

  const options = searchDishes(dishes, category, value).slice(0, MAX_OPTIONS);
  const exact = findDish(dishes, category, value);
  // nada na lista combina com o que foi digitado: vai ser um prato novo
  const isNew = value.trim().length >= 2 && !exact && options.length === 0;
  const showPopup = open && (options.length > 0 || isNew);
  const optionId = (index: number) => `${baseId}-opt-${index}`;

  // opção destacada pelas setas sempre à vista na lista com rolagem
  useEffect(() => {
    if (active < 0) return;
    document.getElementById(`${baseId}-opt-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, baseId]);

  function pick(dish: Dish) {
    dirty.current = false;
    setOpen(false);
    setActive(-1);
    if (onPick) onPick(dish);
    else onChange(dish.name);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      // com uma opção destacada, Enter escolhe em vez de enviar o formulário
      if (open && active >= 0 && options[active]) {
        e.preventDefault();
        pick(options[active]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setActive(-1);
      }
    }
  }

  function handleBlur() {
    setOpen(false);
    setActive(-1);
    // digitou o nome de um prato da lista sem clicar nele: vale como escolha
    if (dirty.current && exact?.active) pick(exact);
    dirty.current = false;
  }

  return (
    <div className="dish-picker">
      <input
        id={id}
        className="input"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showPopup}
        aria-controls={listId}
        aria-activedescendant={showPopup && active >= 0 ? optionId(active) : undefined}
        aria-label={ariaLabel}
        autoComplete="off"
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        onChange={(e) => {
          dirty.current = true;
          setOpen(true);
          setActive(-1);
          onChange(e.target.value);
        }}
      />
      <div className="dish-picker__popup" hidden={!showPopup}>
        <ul
          id={listId}
          role="listbox"
          className="dish-picker__list"
          aria-label={ariaLabel ? `Pratos cadastrados — ${ariaLabel}` : 'Pratos cadastrados'}
        >
          {options.map((dish, index) => {
            const contains = containsLabels(dish);
            return (
              <li
                key={dish.id}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                className="dish-picker__option"
                // mousedown antes do blur do campo: a escolha não se perde
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(dish)}
              >
                <span className="dish-picker__top">
                  <span className="dish-picker__name">{dish.name}</span>
                  {usesLabel(dish.uses) && (
                    <span className="dish-picker__uses">{usesLabel(dish.uses)}</span>
                  )}
                </span>
                {contains.length > 0 && (
                  <span className="dish-picker__flags">Contém {contains.join(', ')}</span>
                )}
              </li>
            );
          })}
        </ul>
        {isNew && (
          <p className="dish-picker__new">
            <Plus size={14} aria-hidden="true" />
            Prato novo: entra na lista ao salvar o cardápio
          </p>
        )}
      </div>
    </div>
  );
}

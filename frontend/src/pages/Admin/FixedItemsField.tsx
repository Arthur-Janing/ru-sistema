import { useState } from 'react';
import { Check, ChevronDown, Plus, RotateCcw } from 'lucide-react';
import { sameDishName } from '../../lib/dishes';
import { parseFixedItemsText } from '../../lib/fixedItems';

// RF01/RF02 — itens fixos de uma refeição em particular. Por padrão toda
// refeição mostra a lista de "Configurações" (arroz, feijão, proteína
// vegetal…); aqui o admin troca essa lista só nesta refeição quando precisar
// (feijão preto, sem arroz integral, nada no café da manhã). `value` null =
// padrão; texto (um item por linha) = lista desta refeição, que vai em
// `fixedItems` no POST /menu (lista vazia = sem itens fixos). Conversão do
// texto em lista: lib/fixedItems.ts.

/**
 * Itens da seção "Fixo" do catálogo de pratos (sql/029) como botões de
 * ligar/desligar: marcar acrescenta a linha no texto, desmarcar tira — sem
 * digitar "Arroz integral" de novo. Itens fora do catálogo continuam
 * digitáveis no campo de texto.
 */
export function FixedItemsCatalog({
  value,
  onChange,
  items,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  items: string[];
  label: string;
}) {
  if (items.length === 0) return null;
  const lines = parseFixedItemsText(value);

  function toggle(item: string) {
    const included = lines.some((line) => sameDishName(line, item));
    onChange(
      (included ? lines.filter((line) => !sameDishName(line, item)) : [...lines, item]).join('\n')
    );
  }

  return (
    <div className="choice-chips" role="group" aria-label={`Itens fixos do catálogo — ${label}`}>
      {items.map((item) => {
        const included = lines.some((line) => sameDishName(line, item));
        return (
          <button
            key={item}
            type="button"
            className="choice-chip"
            aria-pressed={included}
            onClick={() => toggle(item)}
          >
            {included ? (
              <Check size={13} aria-hidden="true" />
            ) : (
              <Plus size={13} aria-hidden="true" />
            )}
            {item}
          </button>
        );
      })}
    </div>
  );
}

// mesma lista, sem olhar a ordem nem acento/maiúsculas
function sameItems(a: string[], b: string[]) {
  return (
    a.length === b.length &&
    a.every((item) => b.some((other) => sameDishName(item, other))) &&
    b.every((item) => a.some((other) => sameDishName(item, other)))
  );
}

/**
 * Itens fixos da refeição, sempre preenchidos: a refeição começa com a lista
 * padrão de Configurações já marcada, e quem preenche só desmarca ou
 * acrescenta o que for diferente naquele dia. Os botões são os itens da
 * seção "Fixo" do catálogo (mais usados primeiro) e os da lista que não
 * estão no catálogo; "Outro item" acrescenta um novo (entra no catálogo ao
 * salvar). Voltar à lista padrão (mesmos itens) volta a `null` — a refeição
 * segue a lista de Configurações, como antes.
 *
 * Fechado, mostra só o resumo ("Arroz branco · Feijão · …") e a seta; a seta
 * abre os botões para a nutricionista mudar rápido quando precisar.
 */
export function FixedItemsField({
  id,
  label,
  value,
  defaultItems,
  onChange,
  compact,
  catalogItems = [],
}: {
  id: string;
  // nome da refeição para leitores de tela ("Almoço de 13/10")
  label: string;
  value: string | null;
  // lista padrão (GET /menu/settings): o que vem marcado
  defaultItems: string[];
  onChange: (value: string | null) => void;
  // na grade da semana: dica mais curta
  compact?: boolean;
  // nomes da seção "Fixo" do catálogo de pratos, mais usados primeiro
  catalogItems?: string[];
}) {
  const [other, setOther] = useState('');
  const [open, setOpen] = useState(false);
  const custom = value !== null;
  const current = custom ? parseFixedItemsText(value) : defaultItems;
  const isOn = (item: string) => current.some((line) => sameDishName(line, item));
  // catálogo (mais usados primeiro), depois a lista padrão e a desta
  // refeição no que faltar — desmarcar nunca some com o botão
  const chips: string[] = [];
  for (const item of [...catalogItems, ...defaultItems, ...current]) {
    if (!chips.some((c) => sameDishName(c, item))) chips.push(item);
  }

  function commit(list: string[]) {
    onChange(sameItems(list, defaultItems) ? null : list.join('\n'));
  }

  function toggle(item: string) {
    commit(isOn(item) ? current.filter((line) => !sameDishName(line, item)) : [...current, item]);
  }

  function addOther() {
    const item = other.trim().replace(/\s+/g, ' ');
    if (item.length < 2) return;
    if (!isOn(item)) commit([...current, item]);
    setOther('');
  }

  return (
    <div className="field fixed-items">
      <button
        type="button"
        className="fixed-items__toggle"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        aria-label={`${open ? 'Fechar' : 'Mudar'} itens fixos — ${label}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="fixed-items__title">Itens fixos</span>
        <span className="fixed-items__summary">
          {current.length > 0 ? current.join(' · ') : 'Nenhum nesta refeição'}
        </span>
        {custom && <span className="badge badge-mustard">Só nesta refeição</span>}
        <ChevronDown size={16} className="fixed-items__chevron" aria-hidden="true" />
      </button>
      <div id={`${id}-panel`} className="fixed-items__panel" hidden={!open}>
        <div className="choice-chips" role="group" aria-label={`Itens fixos — ${label}`}>
          {chips.map((item) => {
            const on = isOn(item);
            return (
              <button
                key={item}
                type="button"
                className="choice-chip"
                aria-pressed={on}
                onClick={() => toggle(item)}
              >
                {on ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Plus size={13} aria-hidden="true" />
                )}
                {item}
              </button>
            );
          })}
        </div>
        <div className="fixed-items__add">
          <input
            id={id}
            className="input"
            maxLength={60}
            aria-label={`Outro item fixo — ${label}`}
            placeholder="Outro item (ex.: Feijão preto)"
            value={other}
            onChange={(e) => setOther(e.target.value)}
            onKeyDown={(e) => {
              // Enter acrescenta o item em vez de enviar o formulário
              if (e.key === 'Enter') {
                e.preventDefault();
                addOther();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Adicionar item fixo — ${label}`}
            onClick={addOther}
          >
            <Plus size={14} /> Adicionar
          </button>
        </div>
        <p className="field__hint fixed-items__hint">
          {custom
            ? current.length === 0
              ? 'Sem itens fixos nesta refeição.'
              : 'Ajustado só nesta refeição.'
            : compact
              ? 'Lista padrão.'
              : 'Lista padrão de “Configurações”. Desmarque ou acrescente para mudar só nesta refeição.'}
          {custom && (
            <button
              type="button"
              className="link-button"
              aria-label={`Voltar aos itens fixos padrão — ${label}`}
              onClick={() => onChange(null)}
            >
              <RotateCcw size={13} aria-hidden="true" /> Voltar ao padrão
            </button>
          )}
        </p>
      </div>
    </div>
  );
}

import { Check, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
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
 * Itens da seção "Fixo" do catálogo de pratos (sql/028) como botões de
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
  // lista padrão (GET /menu/settings) que preenche o campo ao ajustar
  defaultItems: string[];
  onChange: (value: string | null) => void;
  // na grade da semana: só o botão, sem a dica
  compact?: boolean;
  // nomes da seção "Fixo" do catálogo de pratos, para marcar com um toque
  catalogItems?: string[];
}) {
  if (value === null) {
    return (
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => onChange(defaultItems.join('\n'))}
        aria-label={`Ajustar itens fixos — ${label}`}
      >
        <SlidersHorizontal size={14} /> Ajustar itens fixos
      </button>
    );
  }

  return (
    <div className="field">
      <label htmlFor={id}>Itens fixos desta refeição (um por linha)</label>
      <textarea
        id={id}
        className="input"
        rows={compact ? 3 : 4}
        value={value}
        aria-label={`Itens fixos — ${label}`}
        onChange={(e) => onChange(e.target.value)}
      />
      <FixedItemsCatalog value={value} onChange={onChange} items={catalogItems} label={label} />
      {!compact && (
        <span className="muted" style={{ fontSize: '0.75rem' }}>
          Vale só para esta refeição. Deixe vazio para não mostrar itens fixos nela.
        </span>
      )}
      <button
        type="button"
        className="btn btn-sm"
        style={{ alignSelf: 'flex-start' }}
        onClick={() => onChange(null)}
        aria-label={`Voltar aos itens fixos padrão — ${label}`}
      >
        <RotateCcw size={14} /> Voltar ao padrão
      </button>
    </div>
  );
}

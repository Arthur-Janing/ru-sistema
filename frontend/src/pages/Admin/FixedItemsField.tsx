import { RotateCcw, SlidersHorizontal } from 'lucide-react';

// RF01/RF02 — itens fixos de uma refeição em particular. Por padrão toda
// refeição mostra a lista de "Configurações" (arroz, feijão, proteína
// vegetal…); aqui o admin troca essa lista só nesta refeição quando precisar
// (feijão preto, sem arroz integral, nada no café da manhã). `value` null =
// padrão; texto (um item por linha) = lista desta refeição, que vai em
// `fixedItems` no POST /menu (lista vazia = sem itens fixos). Conversão do
// texto em lista: lib/fixedItems.ts.

export function FixedItemsField({
  id,
  label,
  value,
  defaultItems,
  onChange,
  compact,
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

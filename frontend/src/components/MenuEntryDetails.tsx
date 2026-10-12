import { dishFlagChips, garnishFlagChips, type FlagChip } from '../lib/menuFlags';
import { formatAllergens, formatNutritionSummary } from '../lib/nutrition';
import type { MenuEntry } from '../types';

// RF03 — uma refeição no formato do quadro do RU: Fixo, Prato principal,
// Guarnição, Saladas, Sobremesa, com "Lácteos: sim/não", "Glúten: sim/não"
// e "Origem animal: sim/não" por item. Usado no Cardápio público e no
// resumo da tela Avaliar.

function FlagChips({ chips }: { chips: FlagChip[] }) {
  if (chips.length === 0) return null;
  return (
    <ul className="flag-chips" aria-label="Declaração de lácteos, glúten e origem animal">
      {chips.map((c) => (
        <li key={c.key} className={`flag-chip${c.contains ? ' flag-chip--contains' : ''}`}>
          {c.label}
        </li>
      ))}
    </ul>
  );
}

function Block({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="meal-card__block-label">{label}</span>
      {children}
    </div>
  );
}

export function MenuEntryDetails({
  entry,
  fixedItems,
}: {
  entry: MenuEntry;
  // itens servidos todo dia (GET /menu/settings); omitido no resumo do Avaliar
  fixedItems?: string[];
}) {
  const nutritionSummary = formatNutritionSummary(entry.nutrition_info);
  const allergens = formatAllergens(entry.nutrition_info);

  return (
    <div className="meal-card__blocks">
      {fixedItems && fixedItems.length > 0 && (
        <Block label="Fixo">
          <p className="muted">{fixedItems.join(' · ')}</p>
        </Block>
      )}
      <Block label="Prato principal">
        <p className="meal-card__dish">{entry.main_dish}</p>
        <FlagChips chips={dishFlagChips(entry.item_flags?.main_dish)} />
      </Block>
      {entry.garnish && (
        <Block label="Guarnição">
          <p>{entry.garnish}</p>
          <FlagChips chips={garnishFlagChips(entry.item_flags?.garnish)} />
        </Block>
      )}
      {entry.salads && (
        <Block label="Saladas">
          <p>{entry.salads}</p>
        </Block>
      )}
      {entry.sides && (
        <Block label="Acompanhamentos">
          <p className="muted">{entry.sides}</p>
        </Block>
      )}
      {entry.dessert && (
        <Block label="Sobremesa">
          <p>{entry.dessert}</p>
        </Block>
      )}
      {nutritionSummary && <p className="muted">{nutritionSummary}</p>}
      {allergens && <p className="muted">Alérgenos: {allergens}</p>}
    </div>
  );
}

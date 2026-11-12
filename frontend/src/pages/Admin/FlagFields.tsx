import type { DishFlags, GarnishFlags } from '../../types';

// Caixas de sim/não de um item: "Contém lácteos", "Contém glúten" e, na
// guarnição, "Adição intencional de origem animal" (como o quadro do RU).
export function FlagFields({
  idPrefix,
  flags,
  onChange,
  withAnimalOrigin,
}: {
  idPrefix: string;
  flags: DishFlags | GarnishFlags;
  onChange: (flags: DishFlags | GarnishFlags) => void;
  withAnimalOrigin?: boolean;
}) {
  const items: { key: keyof GarnishFlags; label: string }[] = [
    { key: 'lactose', label: 'Contém lácteos' },
    { key: 'gluten', label: 'Contém glúten' },
    ...(withAnimalOrigin
      ? [{ key: 'animal_origin' as const, label: 'Adição de origem animal' }]
      : []),
  ];
  return (
    <div className="flag-fields">
      {items.map(({ key, label }) => (
        <label key={key} className="checkbox-field" htmlFor={`${idPrefix}-${key}`}>
          <input
            id={`${idPrefix}-${key}`}
            type="checkbox"
            checked={Boolean((flags as GarnishFlags)[key])}
            onChange={(e) => onChange({ ...flags, [key]: e.target.checked })}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

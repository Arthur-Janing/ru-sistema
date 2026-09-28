import type { ReactNode } from 'react';

interface ChoiceGroupProps<T extends string> {
  name: string;
  legend: ReactNode;
  options: { value: T; label: string }[];
  value: T | undefined;
  onChange: (value: T) => void;
  required?: boolean;
  error?: string;
  // "row": botões lado a lado (escala, Sim/Não); "list": um por linha (refeições)
  layout?: 'row' | 'list';
  hideLegend?: boolean;
}

/**
 * Grupo de opções exclusivas com cara de botão, mas feito com <input
 * type="radio"> nativo dentro de <fieldset>/<legend>: setas do teclado,
 * leitor de tela ("1 de 5, Ótimo") e foco funcionam sem ARIA extra
 * (acessibilidade desde o início — ver docs/decisoes-tecnicas.md).
 */
export function ChoiceGroup<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  required = false,
  error,
  layout = 'row',
  hideLegend = false,
}: ChoiceGroupProps<T>) {
  const errorId = error ? `${name}-erro` : undefined;

  return (
    <fieldset
      className={`choice-group choice-group--${layout}`}
      aria-describedby={errorId}
      aria-invalid={error ? true : undefined}
    >
      <legend className={hideLegend ? 'visually-hidden' : 'choice-group__legend'}>
        {legend}
        {required && (
          <span className="required-mark" aria-hidden="true">
            {' '}
            *
          </span>
        )}
        {required && <span className="visually-hidden"> (obrigatória)</span>}
      </legend>
      <div className="choice-group__options">
        {options.map((option) => (
          <label key={option.value} className="choice">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {error && (
        <p id={errorId} className="error-text">
          {error}
        </p>
      )}
    </fieldset>
  );
}
